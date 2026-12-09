// `npm run chatbot:bench`: measures how well the assistant's knowledge-base search finds the right
// entries, offline and for free (no chat model; Chroma only for --parity). It searches the
// knowledge base (knowledge/kb/*.md, read like the indexer reads it) with labelled student
// questions (scripts/retrieval-bench/queries.*.json) and prints, for each retrieval setup
// (scripts/retrieval-bench/variants.js), how often an answering entry reaches the prompt.
//
//   npm run chatbot:bench                        the dev questions, every setup
//   npm run chatbot:bench -- --set=test          the held-out test questions (run once, at the end)
//   npm run chatbot:bench -- --variants=B0,E5    only these setups (the first is the baseline)
//   npm run chatbot:bench -- --only=E3,E5        B0 and every setup whose id starts with E3 or E5
//   npm run chatbot:bench -- --failures          list the questions each setup gets wrong
//   npm run chatbot:bench -- --check             only check the questions (labels, copies, coverage)
//   npm run chatbot:bench -- --variants=B0,FINAL --parity   also compare FINAL with the live retriever (needs
//                                                `npm run chroma` and a fresh `npm run chatbot:index`)
//   npm run chatbot:bench -- --json=out.json     save every result
//
// The 64 entries are searched exhaustively in memory, which is exact (Chroma's index returns the
// same at this size; --parity checks it). Embeddings are cached in server/.bench-cache/.
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countWords, kbEntryId } from '../src/modules/chatbot/chatbot.rules.js';
import { loadKbEntries } from '../src/modules/chatbot/knowledge/kbEntries.js';
import { SITE_PAGES } from '../src/modules/chatbot/knowledge/sitePages.js';
import { createEmbedder, createReranker } from './retrieval-bench/embeddings.js';
import {
  KINDS,
  LANGS,
  answersOf,
  compareRuns,
  coverage,
  groupResults,
  mean,
  percentile,
  queryProblems,
  scoreQuery,
  summarize,
} from './retrieval-bench/metrics.js';
import { VARIANTS } from './retrieval-bench/variants.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const BENCH_DIR = path.join(here, 'retrieval-bench');
const CACHE_DIR = path.join(here, '..', '.bench-cache');
const QUERY_FILES = { dev: ['queries.dev.json'], test: ['queries.test.json', 'queries.team.json'] };
// Every entry should answer at least this many questions across dev and test
const MIN_COVERAGE = 2;

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((arg) => /^--([^=]+)(?:=(.*))?$/.exec(arg))
    .filter(Boolean)
    .map(([, key, value]) => [key, value ?? true])
);

// ---------- Printing ----------

const pct = (value) => (value === null || value === undefined ? '–' : (100 * value).toFixed(1));
const fixed = (value, digits = 2) => (value === null || value === undefined ? '–' : value.toFixed(digits));

function printTable(header, rows) {
  const widths = header.map((title, column) => Math.max(String(title).length, ...rows.map((row) => String(row[column]).length)));
  const line = (cells) => cells.map((cell, column) => String(cell).padEnd(widths[column])).join('  ');
  console.log(line(header));
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  rows.forEach((row) => console.log(line(row)));
}

const heading = (text) => console.log(`\n${text}\n`);

// ---------- Questions ----------

async function readQueryFile(file) {
  const { queries = [] } = JSON.parse(await readFile(path.join(BENCH_DIR, file), 'utf8'));
  return queries.map((query) => ({ ...query, file }));
}

async function fileHash(file) {
  return createHash('sha256').update(await readFile(path.join(BENCH_DIR, file))).digest('hex').slice(0, 12);
}

// Team questions are written first and labelled after; unlabelled ones wait outside the test set
async function readSets() {
  const sets = {};
  const waiting = [];
  for (const [set, files] of Object.entries(QUERY_FILES)) {
    sets[set] = [];
    for (const file of files) {
      for (const query of await readQueryFile(file)) {
        if (query.relevant === undefined && file === 'queries.team.json') waiting.push(query);
        else sets[set].push({ ...query, set });
      }
    }
  }
  return { sets, waiting };
}

function printCheck(sets, entries) {
  heading('Questions per set');
  const all = [...sets.dev, ...sets.test];
  const count = (list, key, value) => list.filter((query) => query[key] === value).length;
  printTable(
    ['set', 'total', 'normal', 'advising', ...LANGS, ...KINDS],
    Object.entries(sets).map(([set, list]) => [
      set,
      list.length,
      count(list, 'as', 'normal'),
      count(list, 'as', 'advising'),
      ...LANGS.map((lang) => count(list, 'lang', lang)),
      ...KINDS.map((kind) => count(list, 'kind', kind)),
    ])
  );
  const counts = coverage(all, entries);
  const thin = entries.filter((entry) => counts[entry.id] < MIN_COVERAGE);
  const notInTest = entries.filter((entry) => !sets.test.some((query) => answersOf(query).includes(entry.id)));
  heading(`Coverage: every entry should answer at least ${MIN_COVERAGE} questions (dev + test)`);
  console.log(thin.length ? thin.map((entry) => `  ${entry.id}: ${counts[entry.id]}`).join('\n') : '  every entry does');
  if (notInTest.length) console.log(`\nEntries no test question needs: ${notInTest.map((entry) => entry.id).join(', ')}`);
  return thin.length === 0;
}

// ---------- Running ----------

async function runVariant(id, queries, ctx, titles) {
  const variant = VARIANTS[id];
  const state = await variant.prepare(ctx);
  const results = [];
  for (const query of queries) {
    const start = performance.now();
    const embedBefore = ctx.embeddingMs();
    const { ranked, passed } = await variant.search(state, query, ctx);
    // The setup's own work: embedding time is measured once, separately (fresh query embedding)
    const ms = performance.now() - start - (ctx.embeddingMs() - embedBefore);
    const result = scoreQuery(query, ranked, passed);
    result.ms = ms;
    result.passedWords = passed.reduce((sum, entryId) => sum + titles.get(entryId).words, 0);
    results.push(result);
  }
  return results;
}

function printSummary(runs) {
  heading('Overall (answer-finding over questions with an answer; negatives: share with nothing passed)');
  printTable(
    ['setup', 'hit@1', 'hit@3', 'hit@5', 'hit@passed', 'all@passed(multi)', 'MRR@10', 'nDCG@5', 'precision', 'passed', 'words', 'neg.rejected', 'ms p50/p95'],
    runs.map(([id, results]) => {
      const s = summarize(results);
      return [
        id,
        pct(s.hit1),
        pct(s.hit3),
        pct(s.hit5),
        pct(s.hitPassed),
        `${pct(s.allPassed)} (n=${s.multi})`,
        fixed(s.mrr, 3),
        fixed(s.ndcg, 3),
        pct(s.precision),
        fixed(s.passed, 1),
        fixed(s.words, 0),
        pct(s.rejected),
        `${fixed(s.p50, 1)}/${fixed(s.p95, 1)}`,
      ];
    })
  );
  for (const key of ['lang', 'kind', 'as', 'author']) {
    heading(`By ${key}: correct % (hit@passed; negatives: nothing passed) / MRR@10`);
    const [, first] = runs[0];
    const groups = [...groupResults(first, key).keys()];
    printTable(
      [key, 'n', ...runs.map(([id]) => id)],
      groups.map((group) => [
        group,
        first.filter((result) => result[key] === group).length,
        ...runs.map(([, results]) => {
          const part = results.filter((result) => result[key] === group);
          return `${pct(mean(part.map((result) => result.correct)))} / ${fixed(mean(part.filter((result) => !result.negative).map((result) => result.rr)), 2)}`;
        }),
      ])
    );
  }
  if (runs.length > 1) {
    const [baseId, base] = runs[0];
    heading(`Compared with ${baseId}, question by question`);
    printTable(
      ['setup', 'fixed', 'broken', 'net', 'McNemar p'],
      runs.slice(1).map(([id, results]) => {
        const { fixed: won, broken, net, p } = compareRuns(base, results);
        return [id, won.length, broken.length, net > 0 ? `+${net}` : net, fixed(p, 3)];
      })
    );
  }
}

function printFailures(runs, queries, titles) {
  const byId = new Map(queries.map((query) => [query.id, query]));
  for (const [id, results] of runs) {
    const wrong = results.filter((result) => !result.correct);
    heading(`${id}: ${wrong.length} questions wrong`);
    for (const result of wrong) {
      const query = byId.get(result.id);
      console.log(`[${query.id}] ${query.as} · ${query.lang} · ${query.kind}: "${query.q}"`);
      if (query.previous) console.log(`   after: "${query.previous}"`);
      if (query.pagePath) console.log(`   on page: ${query.pagePath}`);
      const wanted = answersOf(query).map((entryId) => titles.get(entryId).title);
      console.log(`   wanted: ${wanted.length ? wanted.join(' | ') : '(nothing: off-topic)'}${result.firstRank ? ` (first at rank ${result.firstRank})` : ''}`);
      console.log(`   got:    ${result.top.slice(0, 3).map((hit, index) => `${index + 1}. ${titles.get(hit.id).title} (${fixed(hit.score, 3)})`).join('  ')}`);
    }
  }
}

// A setup (FINAL: what production runs) against the real retriever (Chroma +
// knowledge/retriever.js): the benchmark must measure what production returns, or its numbers mean
// nothing. Needs Chroma running with a fresh index.
async function checkParity(queries, setupId, results) {
  const { getChromaClient } = await import('../src/config/chatbot.js');
  try {
    await (await getChromaClient()).heartbeat();
  } catch (err) {
    throw new Error(`--parity needs Chroma (npm run chroma) and a fresh index (npm run chatbot:index): ${err.message}`);
  }
  const { retrieveKnowledge } = await import('../src/modules/chatbot/knowledge/retriever.js');
  const bench = new Map(results.map((result) => [result.id, result.passed]));
  let sameOrder = 0;
  let sameSet = 0;
  const differences = [];
  for (const query of queries) {
    const live = (await retrieveKnowledge(query.q, query.as, { previousQuestion: query.previous })).map((entry) => kbEntryId(entry));
    const mine = bench.get(query.id);
    if (live.join() === mine.join()) sameOrder += 1;
    if ([...live].sort().join() === [...mine].sort().join()) sameSet += 1;
    else differences.push(`  [${query.id}] live: ${live.join(', ')}\n          bench: ${mine.join(', ')}`);
  }
  heading(`Parity with the live retriever (${setupId})`);
  console.log(`Same entries in the same order: ${sameOrder}/${queries.length}; same entries: ${sameSet}/${queries.length}`);
  if (differences.length) console.log(differences.slice(0, 15).join('\n'));
  return sameSet === queries.length;
}

async function main() {
  const entries = await loadKbEntries();
  const titles = new Map(entries.map((entry) => [entry.id, { title: entry.title, words: countWords(`${entry.title} ${entry.body}`) }]));
  const { sets, waiting } = await readSets();

  // Every set is checked on every run: ids are unique across sets and no question copies the KB
  const problems = queryProblems([...sets.dev, ...sets.test], { entries, pages: SITE_PAGES });
  if (problems.length) {
    console.error(`The benchmark questions have problems:\n${problems.map((line) => `  ${line}`).join('\n')}`);
    process.exit(1);
  }
  if (waiting.length) console.warn(`${waiting.length} team questions have no labels yet and are left out of the test set.`);

  const audiences = entries.reduce((sum, entry) => ({ ...sum, [entry.audience]: (sum[entry.audience] ?? 0) + 1 }), {});
  console.log(`Knowledge base: ${entries.length} entries (${Object.entries(audiences).map(([key, n]) => `${key} ${n}`).join(', ')})`);
  console.log(`Question files: ${(await Promise.all(Object.values(QUERY_FILES).flat().map(async (file) => `${file} ${await fileHash(file)}`))).join(', ')}`);

  if (args.check) {
    const complete = printCheck(sets, entries);
    process.exit(complete ? 0 : 1);
  }

  const setName = args.set ?? 'dev';
  const queries = setName === 'all' ? [...sets.dev, ...sets.test] : sets[setName];
  if (!queries) throw new Error(`Unknown set "${setName}": use dev, test or all`);
  let ids;
  if (args.variants) ids = String(args.variants).split(',');
  else if (args.only) {
    const prefixes = String(args.only).split(',');
    // "E1" means E1-…, not E10-…; "E3" also means E3a-…, E3b-…
    const matches = (id, prefix) => new RegExp(`^${prefix}[a-z]?(-|$)`).test(id);
    ids = ['B0', ...Object.keys(VARIANTS).filter((id) => id !== 'B0' && prefixes.some((prefix) => matches(id, prefix)))];
  } else ids = Object.keys(VARIANTS);
  const unknown = ids.filter((id) => !VARIANTS[id]);
  if (unknown.length) throw new Error(`Unknown setups: ${unknown.join(', ')} (known: ${Object.keys(VARIANTS).join(', ')})`);

  // One embedder per model and one reranker per model, shared by every setup of the run
  const embedders = new Map();
  const rerankers = new Map();
  const getEmbedder = (spec = null) => {
    const key = spec ? `${spec.model}|${spec.dtype}` : 'production';
    if (!embedders.has(key)) embedders.set(key, createEmbedder(CACHE_DIR, spec));
    return embedders.get(key);
  };
  const getReranker = (spec) => {
    if (!rerankers.has(spec.model)) rerankers.set(spec.model, createReranker(spec));
    return rerankers.get(spec.model);
  };
  const embed = getEmbedder(null);
  console.log(`Embedding model: ${embed.model} (${embed.dtype}). Set "${setName}": ${queries.length} questions (${queries.filter((query) => !answersOf(query).length).length} negative).`);
  const ctx = {
    entries,
    getEmbedder,
    getReranker,
    embeddingMs: () => [...embedders.values()].reduce((sum, item) => sum + item.spentMs, 0),
  };

  const runs = [];
  for (const id of ids) {
    console.log(`Running ${id}: ${VARIANTS[id].name}`);
    runs.push([id, await runVariant(id, queries, ctx, titles)]);
    for (const item of embedders.values()) await item.save();
  }

  for (const item of embedders.values()) {
    const fresh = await item.timeFreshQueries(queries.slice(0, 20).map((query) => query.q));
    console.log(`Fresh query embedding with ${item.model} (not cached, as in production): p50 ${fixed(percentile(fresh, 50), 1)} ms, p95 ${fixed(percentile(fresh, 95), 1)} ms.`);
  }
  console.log('The "ms" columns below exclude query embedding (reranking is included).');

  printSummary(runs);
  if (args.failures) printFailures(runs, queries, titles);

  let parityOk = true;
  if (args.parity) {
    // --parity compares FINAL (what production runs); --parity=<id> another setup
    const setupId = args.parity === true ? 'FINAL' : String(args.parity);
    const run = runs.find(([id]) => id === setupId);
    if (!run) throw new Error(`--parity needs ${setupId} in the setups run (--variants=B0,${setupId})`);
    parityOk = await checkParity(queries, setupId, run[1]);
  }

  if (args.json) {
    const out = { set: setName, model: embed.model, dtype: embed.dtype, variants: Object.fromEntries(runs.map(([id, results]) => [id, { summary: summarize(results), results }])) };
    await writeFile(String(args.json), JSON.stringify(out, null, 2));
    console.log(`\nSaved every result to ${args.json}`);
  }
  if (!parityOk) process.exit(1);
}

main().catch((err) => {
  console.error(`The benchmark failed: ${err.message}`);
  process.exit(1);
});
