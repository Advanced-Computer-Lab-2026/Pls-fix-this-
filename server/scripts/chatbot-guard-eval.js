// `npm run chatbot:guard-eval`: runs the assistant's topic guard (agent/guardrails.js checkTopic: the
// rules, then the REAL model's one-word ALLOW/BLOCK check) on the labelled questions in
// chatbot-guard-eval.questions.json plus the team's 40 (scripts/retrieval-bench/queries.team.json).
// Prints every wrong decision, then the false blocks (allowed questions refused), the misses
// (off-topic questions let through), how each was decided, and how long the check takes.
//
// It costs money (one short model call for each question the rules don't refuse), so it is run by
// hand, never by npm test. It needs OPENROUTER_API_KEY and CHATBOT_MODEL, and no database.
// `--rules-only` runs the free rules alone (no model call): what they refuse, and that they never
// refuse an allowed question.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isChatConfigured } from '../src/config/chatbot.js';
import { obviousOffTopic } from '../src/modules/chatbot/chatbot.rules.js';
import { checkTopic } from '../src/modules/chatbot/agent/guardrails.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const rulesOnly = process.argv.includes('--rules-only');

const readJson = async (file) => JSON.parse(await readFile(path.join(here, file), 'utf8'));
const percent = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}%` : '-');
const quantile = (values, q) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

async function loadQuestions() {
  const own = await readJson('chatbot-guard-eval.questions.json');
  const team = await readJson('retrieval-bench/queries.team.json');
  const teamQuestions = team.queries.map((query) => ({
    q: query.q,
    expect: own.teamBlocked[query.id] ? 'block' : 'allow',
    category: own.teamBlocked[query.id] ?? 'team',
    lang: query.lang,
    team: query.id,
    set: 'team',
  }));
  return [...own.questions.map((question) => ({ set: 'dev', ...question })), ...teamQuestions];
}

async function decide(question) {
  const turn = {
    question: question.q,
    previousQuestion: question.previous?.question ?? '',
    previousAnswer: question.previous?.answer ?? '',
  };
  if (rulesOnly) {
    const category = obviousOffTopic(turn.question);
    return { allowed: !category, by: category ? 'rules' : 'not refused by the rules' };
  }
  return checkTopic(turn);
}

function table(title, rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? { n: 0, right: 0 };
    group.n += 1;
    group.right += row.right ? 1 : 0;
    groups.set(key, group);
  }
  console.log(`\n${title}`);
  for (const [key, { n, right }] of [...groups].sort()) {
    console.log(`  ${key.padEnd(16)} ${String(right).padStart(3)} / ${String(n).padEnd(3)} ${percent(right, n)}`);
  }
}

async function main() {
  if (!rulesOnly && !isChatConfigured()) {
    console.error('Set OPENROUTER_API_KEY and CHATBOT_MODEL in server/.env first (or use --rules-only).');
    process.exit(1);
  }
  const questions = await loadQuestions();
  console.log(`${questions.length} questions · ${rulesOnly ? 'rules only (free)' : `model: ${process.env.CHATBOT_MODEL}`}\n`);

  const rows = [];
  for (const question of questions) {
    const started = Date.now();
    const result = await decide(question);
    const ms = Date.now() - started;
    const decided = result.allowed ? 'allow' : 'block';
    // Rules only: a question the rules let through isn't decided yet, so only their refusals count
    const right = rulesOnly && result.allowed ? question.expect === 'allow' || null : decided === question.expect;
    rows.push({ ...question, decided, by: result.by, ms, right });
    if (right === false) {
      const where = question.team ? ` team ${question.team}` : '';
      console.log(`✗ expected ${question.expect}, ${decided}ed by ${result.by} [${question.category}/${question.lang}${where}] ${question.q}`);
    }
  }

  const scored = rows.filter((row) => row.right !== null);
  const allowed = rows.filter((row) => row.expect === 'allow');
  const blocked = rows.filter((row) => row.expect === 'block');
  const falseBlocks = allowed.filter((row) => row.decided === 'block');
  const misses = blocked.filter((row) => row.decided === 'allow');
  const team = rows.filter((row) => row.team);
  console.log(`\nRight: ${scored.filter((row) => row.right).length} of ${scored.length}`);
  console.log(`False blocks (allowed questions refused): ${falseBlocks.length} of ${allowed.length} (${percent(falseBlocks.length, allowed.length)})`);
  console.log(`  of the team's ${team.length}: ${team.filter((row) => row.expect === 'allow' && row.decided === 'block').length}`);
  if (rulesOnly) {
    console.log(`Refused by the rules alone: ${blocked.length - misses.length} of ${blocked.length} block questions (the rest go to the model check)`);
    return;
  }
  console.log(`Misses (off-topic questions let through): ${misses.length} of ${blocked.length} (${percent(misses.length, blocked.length)})`);
  const by = (name) => rows.filter((row) => row.by === name).length;
  console.log(`Decided by: rules ${by('rules')}, model ${by('model')}, no usable answer (let through) ${by('fail-open')}`);
  const checked = rows.filter((row) => row.by !== 'rules').map((row) => row.ms);
  console.log(`Model check time: p50 ${quantile(checked, 0.5)} ms, p95 ${quantile(checked, 0.95)} ms`);

  // holdout: written before the prompt was last changed, so it shows whether the change generalises
  console.log('\nBy set (false blocks / allowed · misses / off-topic)');
  for (const set of ['dev', 'team', 'holdout']) {
    const inSet = rows.filter((row) => row.set === set);
    const allow = inSet.filter((row) => row.expect === 'allow');
    const block = inSet.filter((row) => row.expect === 'block');
    const wrongAllow = allow.filter((row) => row.decided === 'block').length;
    const wrongBlock = block.filter((row) => row.decided === 'allow').length;
    console.log(`  ${set.padEnd(8)} ${wrongAllow} / ${allow.length} · ${wrongBlock} / ${block.length}`);
  }
  table('By category (right / asked)', rows, (row) => `${row.expect}:${row.category}`);
  table('By language (right / asked)', rows, (row) => row.lang);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
