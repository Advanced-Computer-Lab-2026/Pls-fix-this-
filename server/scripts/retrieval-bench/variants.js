// The retrieval setups the benchmark compares. Each one is
//   { name, prepare(ctx) -> state, search(state, query, ctx) -> { ranked, passed } }
// ctx: { entries (knowledge/kbEntries.js loadKbEntries), getEmbedder(spec), getReranker(spec) }
// ranked: [{ id, score }] for every entry this student type may get, best first
// passed: the entry ids that would be added to the prompt
//
// B0 is the search before 8 Dec 2026 (dense only): one vector per entry for title + questions +
// body, the question's vector, cosine similarity (the vectors are normalised, so a dot product),
// only entries for the student's type, the top 3. FINAL is the search production runs now
// (knowledge/retriever.js, same functions and constants); `--parity` checks they agree.
// Every experiment (E1…E11, see docs/CHATBOT_RETRIEVAL_EVAL.md) is B0 with one thing changed;
// the combinations of the winners are the C… setups.
//
// Since the experiments, the E10 phrasings (overlays/) are part of the knowledge base itself, so
// every setup now runs on the enriched knowledge base and the overlays add nothing (repeated
// phrasings are skipped). The report's numbers were measured before that merge.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FOLLOW_UP_MAX_WORDS,
  KB_DENSE_WEIGHT,
  KB_MARGIN,
  KB_MAX_RESULTS,
  countWords,
  forAudience,
  kbEntryText,
  pageAt,
  pagesFor,
} from '../../src/modules/chatbot/chatbot.rules.js';
import { SITE_PAGES } from '../../src/modules/chatbot/knowledge/sitePages.js';
import {
  basicTokens,
  buildBm25,
  fuseScores,
  glossaryTerms,
  minMax,
  mmr,
  normalizeText,
  normalizedTokens,
  pickEntries,
  rankIds,
  rrf,
  scoreBm25,
} from './ranking.js';

// The number of entries sent before 8 Dec 2026
const OLD_KB_RESULTS = 3;

const OVERLAY_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'overlays');

export function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

const unit = (vector) => {
  const length = Math.sqrt(dot(vector, vector)) || 1;
  return vector.map((value) => value / length);
};

// ---------- Models ----------

export const MODELS = {
  minilm: { model: 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', dtype: 'q8' },
  distiluse: { model: 'Xenova/distiluse-base-multilingual-cased-v2', dtype: 'q8' },
};
export const RERANKERS = {
  mmarco: { model: 'cross-encoder/mmarco-mMiniLMv2-L12-H384-v1', dtype: 'fp32', file: 'model_quint8_avx2' },
  msmarcoEn: { model: 'Xenova/ms-marco-MiniLM-L-6-v2', dtype: 'q8' },
};

// ---------- What gets embedded ----------

// The body cut into windows of about `size` words, at sentence ends
function windowsOf(body, size = 50) {
  const sentences = body.split(/(?<=[.!?:])\s+/).filter(Boolean);
  const windows = [];
  let current = [];
  for (const sentence of sentences) {
    current.push(sentence);
    if (countWords(current.join(' ')) >= size) {
      windows.push(current.join(' '));
      current = [];
    }
  }
  if (current.length) windows.push(current.join(' '));
  return windows;
}

// [{ ids: [entry ids], text, prefix: 'passage' | 'query' }]
function buildUnits(entries, mode) {
  const units = [];
  const add = (entry, text, prefix = 'passage') => units.push({ ids: [entry.id], text, prefix });
  const titleQuestions = (entry) => `${entry.title}\nQuestions: ${entry.questions.join('; ')}`;
  if (mode === 'merged') {
    const groups = new Map();
    for (const entry of entries) {
      const group = `${entry.audience}|${entry.pages[0] ?? ''}`;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(entry);
    }
    for (const members of groups.values()) {
      units.push({ ids: members.map((entry) => entry.id), text: members.map(kbEntryText).join('\n\n'), prefix: 'passage' });
    }
    return units;
  }
  for (const entry of entries) {
    if (mode === 'entry') add(entry, kbEntryText(entry));
    else if (mode === 'body') add(entry, entry.body);
    else if (mode === 'title-body') add(entry, `${entry.title}\n${entry.body}`);
    else if (mode === 'title-questions') add(entry, titleQuestions(entry));
    else if (mode === 'windows') {
      add(entry, titleQuestions(entry));
      windowsOf(entry.body).forEach((window) => add(entry, `${entry.title}\n${window}`));
    } else if (mode === 'multi' || mode === 'multi-q' || mode === 'multi-entry') {
      add(entry, entry.title);
      entry.questions.forEach((question) => add(entry, question, mode === 'multi-q' ? 'query' : 'passage'));
      add(entry, mode === 'multi-entry' ? kbEntryText(entry) : entry.body);
    } else throw new Error(`Unknown units "${mode}"`);
  }
  return units;
}

// Extra questions for some entries (experiment E10), from overlays/<name>.json: { entryId: [...] }
function withOverlays(entries, names = []) {
  const extra = {};
  for (const name of names) {
    const overlay = JSON.parse(readFileSync(path.join(OVERLAY_DIR, `${name}.json`), 'utf8')).questions;
    for (const [id, questions] of Object.entries(overlay)) {
      if (!entries.some((entry) => entry.id === id)) throw new Error(`Overlay ${name}: unknown entry "${id}"`);
      extra[id] = [...(extra[id] ?? []), ...questions];
    }
  }
  // Phrasings the knowledge base already has (merged since) are not added twice
  return entries.map((entry) => {
    const added = (extra[entry.id] ?? []).filter((question) => !entry.questions.includes(question));
    return added.length ? { ...entry, questions: [...entry.questions, ...added] } : entry;
  });
}

// ---------- The pipeline ----------

const DEFAULTS = {
  units: 'entry', // see buildUnits
  aggregate: 'max', // an entry's score from its vectors: max, or top2 (mean of the best two)
  embedding: null, // null = production (e5-small q8), else a MODELS spec
  dense: true,
  bm25: null, // { k1, b, weights: { title, questions, body }, tokens: 'basic' | 'normalized', glossary }
  fusion: 'rrf', // rrf | weighted
  rrfK: 60,
  alpha: 0.5, // weighted: share of the dense score
  denseNormalize: false,
  denseGlossary: false,
  followUp: 'none', // none | concat | short | blend
  pageBoost: 0,
  simulatePages: false, // give questions without a page a random page, to measure harm
  rerank: null, // { ...RERANKERS spec, depth }
  mmr: null, // { lambda, pool }
  overlays: [],
  select: { k: OLD_KB_RESULTS },
};

// A deterministic "random" page for a question asked from no particular page
function pageFor(query, simulate) {
  const pages = pagesFor(SITE_PAGES, query.as);
  if (query.pagePath) return pageAt(pages, query.pagePath)?.id ?? null;
  if (!simulate) return null;
  const linkable = pages.filter((page) => page.linkable !== false);
  const hash = [...query.id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  return linkable[hash % linkable.length].id;
}

function makeVariant(name, options = {}) {
  const c = { ...DEFAULTS, ...options, select: { ...DEFAULTS.select, ...options.select } };
  return {
    name,
    config: c,

    async prepare({ entries: baseEntries, getEmbedder, getReranker }) {
      const entries = withOverlays(baseEntries, c.overlays);
      const embed = getEmbedder(c.embedding);
      const units = buildUnits(entries, c.units);
      const passages = units.filter((u) => u.prefix === 'passage');
      const passageVectors = await embed.passages(passages.map((u) => u.text));
      passages.forEach((u, index) => {
        u.vector = passageVectors[index];
      });
      for (const u of units.filter((item) => item.prefix === 'query')) u.vector = await embed.query(u.text);
      // One vector per whole entry: the tie-break for merged units and the similarity for MMR
      const entryVectors = new Map(entries.map((entry, index) => [entry.id, index]));
      const wholeVectors = await embed.passages(entries.map(kbEntryText));
      const tokens = c.bm25?.tokens === 'normalized' ? normalizedTokens : basicTokens;
      return {
        entries,
        byId: new Map(entries.map((entry) => [entry.id, entry])),
        embed,
        units,
        whole: new Map([...entryVectors].map(([id, index]) => [id, wholeVectors[index]])),
        bm25: c.bm25 ? buildBm25(entries, { ...c.bm25, tokens }) : null,
        tokens,
        reranker: c.rerank ? getReranker(c.rerank) : null,
      };
    },

    async search(state, query) {
      const { byId, embed, units } = state;
      const allowed = state.entries.filter((entry) => forAudience(entry.audience, query.as));
      const isAllowed = new Set(allowed.map((entry) => entry.id));

      // The question, with the message before it when this setup uses it
      const useContext = query.previous && (c.followUp === 'concat' || c.followUp === 'blend' || (c.followUp === 'short' && countWords(query.q) < FOLLOW_UP_MAX_WORDS));
      const text = useContext && c.followUp !== 'blend' ? `${query.previous} ${query.q}` : query.q;
      const bm25Text = useContext ? `${query.previous} ${query.q}` : query.q;

      // Dense: the best (or best two) of each entry's vectors
      let denseText = c.denseNormalize ? normalizeText(text) : text;
      if (c.denseGlossary) {
        const terms = glossaryTerms(text);
        if (terms) denseText = `${denseText} ${terms}`;
      }
      let vector = await embed.query(denseText);
      if (c.followUp === 'blend' && useContext) {
        const before = await embed.query(query.previous);
        vector = unit(vector.map((value, index) => 0.7 * value + 0.3 * before[index]));
      }
      const perEntry = new Map();
      for (const item of units) {
        const score = dot(vector, item.vector);
        for (const id of item.ids) if (isAllowed.has(id)) perEntry.set(id, [...(perEntry.get(id) ?? []), score]);
      }
      const dense = new Map();
      for (const [id, scores] of perEntry) {
        const sorted = scores.sort((a, b) => b - a);
        let score = c.aggregate === 'top2' && sorted.length > 1 ? (sorted[0] + sorted[1]) / 2 : sorted[0];
        if (c.units === 'merged') score += 0.001 * dot(vector, state.whole.get(id));
        dense.set(id, score);
      }

      // Lexical, and the fusion of the two
      let fused = dense;
      if (state.bm25) {
        let tokens = state.tokens(bm25Text);
        if (c.bm25.glossary) tokens = [...tokens, ...state.tokens(glossaryTerms(bm25Text))];
        const lexical = new Map([...scoreBm25(state.bm25, tokens)].filter(([id]) => isAllowed.has(id)));
        if (!c.dense) fused = lexical;
        else if (c.fusion === 'rrf') {
          const matched = new Map([...lexical].filter(([, score]) => score > 0));
          fused = rrf([rankIds(dense), rankIds(matched)], { k: c.rrfK });
          for (const id of dense.keys()) if (!fused.has(id)) fused.set(id, 0);
        } else {
          fused = fuseScores(dense, lexical, c.alpha);
        }
      }

      // The page the student is on
      const pageId = c.pageBoost ? pageFor(query, c.simulatePages) : null;
      if (pageId) {
        const normalised = minMax(fused);
        fused = new Map([...normalised].map(([id, score]) => [id, score + (byId.get(id).pages.includes(pageId) ? c.pageBoost : 0)]));
      }

      let ranked = rankIds(fused).map((id) => ({ id, score: fused.get(id), relevance: dense.get(id) }));

      if (state.reranker) {
        const top = ranked.slice(0, c.rerank.depth);
        const scores = await state.reranker.score(text, top.map((hit) => kbEntryText(byId.get(hit.id))));
        const reordered = top.map((hit, index) => ({ ...hit, score: scores[index] })).sort((a, b) => b.score - a.score);
        ranked = [...reordered, ...ranked.slice(c.rerank.depth)];
      }

      let passed;
      if (c.mmr) {
        const pool = ranked.slice(0, c.mmr.pool);
        const normalised = minMax(new Map(pool.map((hit) => [hit.id, hit.score])));
        const similarity = (a, b) => dot(state.whole.get(a), state.whole.get(b));
        passed = mmr(pool.map((hit) => ({ id: hit.id, score: normalised.get(hit.id) })), similarity, { k: c.select.k, lambda: c.mmr.lambda });
      } else {
        passed = pickEntries(ranked, c.select);
      }
      return { ranked: ranked.map(({ id, score }) => ({ id, score })), passed };
    },
  };
}

// ---------- The setups ----------

const BM25 = { k1: 1.2, b: 0.75, weights: { title: 1, questions: 1, body: 1 }, tokens: 'basic', glossary: false };

export const VARIANTS = {
  B0: makeVariant(`The search before 8 Dec 2026: one vector per entry (title + questions + body), dense only, top ${OLD_KB_RESULTS}`),

  // E1: how many entries reach the prompt
  'E1-k1': makeVariant('top 1', { select: { k: 1 } }),
  'E1-k2': makeVariant('top 2', { select: { k: 2 } }),
  'E1-k4': makeVariant('top 4', { select: { k: 4 } }),
  'E1-k5': makeVariant('top 5', { select: { k: 5 } }),
  'E1-k6': makeVariant('top 6', { select: { k: 6 } }),
  'E1-k8': makeVariant('top 8', { select: { k: 8 } }),

  // E2: a relevance cutoff (cosine similarity), and a dynamic k (entries close to the best one)
  'E2-t80': makeVariant('top 3 with cosine >= 0.80', { select: { minRelevance: 0.8 } }),
  'E2-t82': makeVariant('top 3 with cosine >= 0.82', { select: { minRelevance: 0.82 } }),
  'E2-t84': makeVariant('top 3 with cosine >= 0.84', { select: { minRelevance: 0.84 } }),
  'E2-t86': makeVariant('top 3 with cosine >= 0.86', { select: { minRelevance: 0.86 } }),
  'E2-m02': makeVariant('up to 5 within 0.02 of the best', { select: { k: 5, margin: 0.02 } }),
  'E2-m04': makeVariant('up to 5 within 0.04 of the best', { select: { k: 5, margin: 0.04 } }),
  'E2-m06': makeVariant('up to 5 within 0.06 of the best', { select: { k: 5, margin: 0.06 } }),

  // E3: chunking (what one vector covers)
  'E3a-body': makeVariant('one vector of the body only', { units: 'body' }),
  'E3a-title-body': makeVariant('one vector of title + body (no questions)', { units: 'title-body' }),
  'E3a-title-q': makeVariant('one vector of title + questions (no body)', { units: 'title-questions' }),
  'E3b-windows': makeVariant('smaller: title + questions, and ~50-word body windows; best vector per entry', { units: 'windows' }),
  'E3c-multi': makeVariant('multi-vector: title, each question, body; best vector per entry', { units: 'multi' }),
  'E3c-multi-q': makeVariant('multi-vector, questions embedded as queries ("query: ")', { units: 'multi-q' }),
  'E3c-multi-top2': makeVariant('multi-vector, entry = mean of its best two vectors', { units: 'multi', aggregate: 'top2' }),
  'E3c-multi-entry': makeVariant('multi-vector with the whole entry instead of the body', { units: 'multi-entry' }),
  'E3d-merged': makeVariant('larger: entries of the same main page merged into one vector', { units: 'merged' }),

  // E4: another embedding model of 150 MB or less
  'E4-minilm': makeVariant('paraphrase-multilingual-MiniLM-L12-v2 (q8, 118 MB)', { embedding: MODELS.minilm }),
  'E4-distiluse': makeVariant('distiluse-base-multilingual-cased-v2 (q8, 135 MB)', { embedding: MODELS.distiluse }),

  // E5: lexical search (BM25) alone and fused with the dense search
  'E5-bm25': makeVariant('BM25 alone', { dense: false, bm25: BM25 }),
  'E5-bm25-w': makeVariant('BM25 alone, title and questions counted twice', { dense: false, bm25: { ...BM25, weights: { title: 2, questions: 2, body: 1 } } }),
  'E5-bm25-b03': makeVariant('BM25 alone, b = 0.3', { dense: false, bm25: { ...BM25, b: 0.3 } }),
  'E5-rrf10': makeVariant('hybrid: dense + BM25, RRF k=10', { bm25: BM25, rrfK: 10 }),
  'E5-rrf30': makeVariant('hybrid: dense + BM25, RRF k=30', { bm25: BM25, rrfK: 30 }),
  'E5-rrf60': makeVariant('hybrid: dense + BM25, RRF k=60', { bm25: BM25, rrfK: 60 }),
  'E5-w03': makeVariant('hybrid: 0.3 dense + 0.7 BM25 (min-max)', { bm25: BM25, fusion: 'weighted', alpha: 0.3 }),
  'E5-w05': makeVariant('hybrid: 0.5 dense + 0.5 BM25 (min-max)', { bm25: BM25, fusion: 'weighted', alpha: 0.5 }),
  'E5-w07': makeVariant('hybrid: 0.7 dense + 0.3 BM25 (min-max)', { bm25: BM25, fusion: 'weighted', alpha: 0.7 }),

  // E6: Arabic normalisation and the Franco/Egyptian glossary
  'E6-bm25-norm': makeVariant('BM25 alone, normalised Arabic + light stemming', { dense: false, bm25: { ...BM25, tokens: 'normalized' } }),
  'E6-bm25-gloss': makeVariant('BM25 alone, normalised + glossary', { dense: false, bm25: { ...BM25, tokens: 'normalized', glossary: true } }),
  'E6-dense-norm': makeVariant('dense, question normalised first', { denseNormalize: true }),
  'E6-dense-gloss': makeVariant('dense, glossary English words added to the question', { denseGlossary: true }),
  'E6-rrf-norm-gloss': makeVariant('hybrid RRF 60 with normalised + glossary BM25', { bm25: { ...BM25, tokens: 'normalized', glossary: true } }),

  // E7: follow-up questions use the message before
  'E7-concat': makeVariant('previous message + question', { followUp: 'concat' }),
  'E7-short': makeVariant('previous message + question when the question has < 6 words', { followUp: 'short' }),
  'E7-blend': makeVariant('vector 0.7 question + 0.3 previous message', { followUp: 'blend' }),

  // E8: boost the entries about the page the student is on
  'E8-b005': makeVariant('page boost 0.05', { pageBoost: 0.05 }),
  'E8-b01': makeVariant('page boost 0.1', { pageBoost: 0.1 }),
  'E8-b02': makeVariant('page boost 0.2', { pageBoost: 0.2 }),
  'E8-b005-sim': makeVariant('page boost 0.05, other questions on a random page (harm check)', { pageBoost: 0.05, simulatePages: true }),
  'E8-b01-sim': makeVariant('page boost 0.1, other questions on a random page (harm check)', { pageBoost: 0.1, simulatePages: true }),
  'E8-b03': makeVariant('page boost 0.3', { pageBoost: 0.3 }),
  'E8-b02-sim': makeVariant('page boost 0.2, other questions on a random page (harm check)', { pageBoost: 0.2, simulatePages: true }),
  'E8-b03-sim': makeVariant('page boost 0.3, other questions on a random page (harm check)', { pageBoost: 0.3, simulatePages: true }),

  // E9: a cross-encoder reranks the first stage's best entries
  'E9-mmarco10': makeVariant('rerank top 10 with mmarco-mMiniLMv2 (multilingual, 119 MB)', { rerank: { ...RERANKERS.mmarco, depth: 10 } }),
  'E9-mmarco15': makeVariant('rerank top 15 with mmarco-mMiniLMv2', { rerank: { ...RERANKERS.mmarco, depth: 15 } }),
  'E9-msmarco10': makeVariant('rerank top 10 with ms-marco-MiniLM-L-6 (English only, 23 MB)', { rerank: { ...RERANKERS.msmarcoEn, depth: 10 } }),

  // E10: knowledge-base updates (extra questions per entry, overlays/*.json)
  'E10-manual': makeVariant('extra questions written for the dev failures of B0', { overlays: ['e10-manual'] }),
  'E10-synthetic': makeVariant('5-8 extra questions per entry, written for every entry (doc2query)', { overlays: ['e10-synthetic'] }),
  'E10-both': makeVariant('both overlays', { overlays: ['e10-manual', 'e10-synthetic'] }),

  // E11: diversity among the three passed entries
  'E11-mmr05': makeVariant('MMR lambda 0.5 over the top 10', { mmr: { lambda: 0.5, pool: 10 } }),
  'E11-mmr07': makeVariant('MMR lambda 0.7 over the top 10', { mmr: { lambda: 0.7, pool: 10 } }),
};

// ---------- Combinations (phase 3): the winners added one at a time, best first ----------

const GLOSS = { denseGlossary: true };
const KB_BOTH = { overlays: ['e10-manual', 'e10-synthetic'] };
const HYBRID = { bm25: { ...BM25, tokens: 'normalized', glossary: true } };
const C2 = { ...GLOSS, ...KB_BOTH };

Object.assign(VARIANTS, {
  C1: makeVariant('B0 + glossary on the dense question (E6)', GLOSS),
  C2: makeVariant('C1 + knowledge-base phrasings, manual and synthetic (E10)', C2),
  'C2-syn': makeVariant('C1 + synthetic phrasings only', { ...GLOSS, overlays: ['e10-synthetic'] }),
  'C3-rrf60': makeVariant('C2 + hybrid BM25 (normalised + glossary), RRF 60', { ...C2, ...HYBRID }),
  'C3-rrf10': makeVariant('C2 + hybrid BM25, RRF 10', { ...C2, ...HYBRID, rrfK: 10 }),
  'C3-w05': makeVariant('C2 + hybrid BM25, 0.5/0.5', { ...C2, ...HYBRID, fusion: 'weighted', alpha: 0.5 }),
  'C3-w07': makeVariant('C2 + hybrid BM25, 0.7 dense / 0.3 BM25', { ...C2, ...HYBRID, fusion: 'weighted', alpha: 0.7 }),
  'C3-w08': makeVariant('C2 + hybrid BM25, 0.8 dense / 0.2 BM25', { ...C2, ...HYBRID, fusion: 'weighted', alpha: 0.8 }),
  'C3-multi': makeVariant('C2 + multi-vector (title, each question, whole entry) (E3c)', { ...C2, units: 'multi-entry' }),
});

const C3 = { ...C2, ...HYBRID, fusion: 'weighted', alpha: 0.7 };

Object.assign(VARIANTS, {
  C3: makeVariant('C2 + hybrid BM25 (normalised + glossary), 0.7 dense / 0.3 BM25', C3),
  'C4-b01': makeVariant('C3 + page boost 0.1 (E8)', { ...C3, pageBoost: 0.1 }),
  'C4-b02': makeVariant('C3 + page boost 0.2', { ...C3, pageBoost: 0.2 }),
  'C4-b01-sim': makeVariant('C3 + page boost 0.1, other questions on a random page (harm check)', { ...C3, pageBoost: 0.1, simulatePages: true }),
  'C4-b02-sim': makeVariant('C3 + page boost 0.2, other questions on a random page (harm check)', { ...C3, pageBoost: 0.2, simulatePages: true }),
  'C5-short': makeVariant('C3 + page boost 0.1 + previous message for short questions (E7)', { ...C3, pageBoost: 0.1, followUp: 'short' }),
  'C5-concat': makeVariant('C3 + page boost 0.1 + previous message always', { ...C3, pageBoost: 0.1, followUp: 'concat' }),
});

const C5 = { ...C3, pageBoost: 0.1, followUp: 'short' };

Object.assign(VARIANTS, {
  C5: makeVariant('C3 + page boost 0.1 + previous message for short questions', C5),
  'C6-k4': makeVariant('C5, top 4 (E1)', { ...C5, select: { k: 4 } }),
  'C6-k5': makeVariant('C5, top 5', { ...C5, select: { k: 5 } }),
  'C6-m02': makeVariant('C5, up to 5 within 0.02 cosine of the best (E2)', { ...C5, select: { k: 5, margin: 0.02 } }),
  'C6-m04': makeVariant('C5, up to 5 within 0.04 cosine of the best', { ...C5, select: { k: 5, margin: 0.04 } }),
  'C6-t80': makeVariant('C5, top 3 with cosine >= 0.80', { ...C5, select: { minRelevance: 0.8 } }),
  'C6-t82': makeVariant('C5, top 3 with cosine >= 0.82', { ...C5, select: { minRelevance: 0.82 } }),
});

// The setup chosen on the dev set (docs/CHATBOT_RETRIEVAL_EVAL.md) and now run by production
// (knowledge/retriever.js): C3, the previous message for short questions, and up to 5 entries
// within 0.04 cosine of the best, with production's own constants. The page boost is left out:
// once C3 is in, it changes no hit on dev.
export const FINAL = { ...C3, alpha: KB_DENSE_WEIGHT, followUp: 'short', select: { k: KB_MAX_RESULTS, margin: KB_MARGIN } };

Object.assign(VARIANTS, {
  'C5-nopage': makeVariant('C3 + previous message for short questions (no page boost)', { ...C3, followUp: 'short' }),
  FINAL: makeVariant('C3 + previous message for short questions + up to 5 within 0.04 of the best', FINAL),
});

