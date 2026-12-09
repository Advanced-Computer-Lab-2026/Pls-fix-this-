// The pure parts of the retrieval benchmark (scripts/retrieval-bench.js): checking the labelled
// questions, scoring one search, summing up a run and comparing two runs. No model, no files.
import { STUDENT_TYPES, forAudience, pageAt, pagesFor } from '../../src/modules/chatbot/chatbot.rules.js';

export const LANGS = ['en', 'franco', 'ar', 'mixed'];
export const KINDS = ['paraphrase', 'keyword', 'typo', 'follow-up', 'this-page', 'multi-intent', 'negative'];
// A label's grade: 2 = the entry answers the question, 1 = it helps
export const ANSWERS = 2;
export const MRR_DEPTH = 10;
export const NDCG_DEPTH = 5;

// The entries that answer a question (graded 2)
export const answersOf = (query) => Object.keys(query.relevant ?? {}).filter((id) => query.relevant[id] === ANSWERS);

// ---------- Checking the questions ----------

// Lower case, Arabic letter variants unified, diacritics and punctuation removed: for spotting a
// benchmark question copied from the knowledge base
export function normalizeForMatch(text = '') {
  return String(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const wordCount = (text) => (text ? text.split(' ').length : 0);
const containsPhrase = (text, phrase) => ` ${text} `.includes(` ${phrase} `);

// The knowledge-base question line a benchmark question copies, or null. A copy is the same text,
// or one containing the other when the contained one has at least 4 words (a short line such as
// "top up" may appear in any question about topping up: that is not a copy).
export function copiedQuestion(question, kbQuestions = []) {
  const asked = normalizeForMatch(question);
  for (const line of kbQuestions) {
    const known = normalizeForMatch(line);
    if (!known) continue;
    if (asked === known) return line;
    if (wordCount(known) >= 4 && containsPhrase(asked, known)) return line;
    if (wordCount(asked) >= 4 && containsPhrase(known, asked)) return line;
  }
  return null;
}

// Everything wrong with the labelled questions, one line each; [] when they are fine.
// queries: every question of every set (ids must be unique across sets); entries: loadKbEntries();
// pages: SITE_PAGES
export function queryProblems(queries, { entries, pages }) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const kbQuestions = entries.flatMap((entry) => entry.questions);
  const seen = new Set();
  const problems = [];
  for (const query of queries) {
    const say = (problem) => problems.push(`${query.id ?? '(no id)'} "${query.q}": ${problem}`);
    if (!query.id) say('it has no id');
    else if (seen.has(query.id)) say('its id is used twice');
    seen.add(query.id);
    if (typeof query.q !== 'string' || !query.q.trim()) say('it has no question');
    if (!STUDENT_TYPES.includes(query.as)) say(`"as" must be one of ${STUDENT_TYPES.join(', ')}`);
    if (!LANGS.includes(query.lang)) say(`"lang" must be one of ${LANGS.join(', ')}`);
    if (!KINDS.includes(query.kind)) say(`"kind" must be one of ${KINDS.join(', ')}`);

    const { relevant } = query;
    if (!relevant || typeof relevant !== 'object' || Array.isArray(relevant)) {
      say('"relevant" must be an object { "<entry id>": 1 | 2 }');
      continue;
    }
    for (const [id, grade] of Object.entries(relevant)) {
      const entry = byId.get(id);
      if (!entry) say(`unknown entry "${id}"`);
      else if (!forAudience(entry.audience, query.as)) say(`"${id}" is for ${entry.audience} students, not ${query.as}`);
      if (grade !== 1 && grade !== ANSWERS) say(`"${id}" must be graded 1 or 2`);
    }
    const answers = answersOf(query);
    if (query.kind === 'negative' && Object.keys(relevant).length) say('a negative question has no relevant entries');
    if (query.kind !== 'negative' && !answers.length) say('it needs an entry graded 2 (or kind "negative")');
    if (query.kind === 'multi-intent' && answers.length < 2) say('a multi-intent question needs 2 entries graded 2');
    if (query.kind === 'follow-up' && !(typeof query.previous === 'string' && query.previous.trim())) {
      say('a follow-up needs "previous" (the message before it)');
    }
    if (query.kind === 'this-page' && query.pagePath === undefined) say('a this-page question needs "pagePath"');
    if (query.pagePath !== undefined && !pageAt(pagesFor(pages, query.as), query.pagePath)) {
      say(`"${query.pagePath}" is not a page a ${query.as} student can open`);
    }
    // The guard protects the held-out test set. Dev questions are exempt: the knowledge base is
    // edited from dev failures (experiment E10), so some dev wording is in it by design. Team
    // questions ("source": "team") were written without seeing the knowledge base, so one that
    // matches a questions line is how students really ask, not a copy.
    const copied = query.set === 'dev' || query.source === 'team' ? null : copiedQuestion(query.q, kbQuestions);
    if (copied) say(`it copies the knowledge-base question "${copied}"`);
    if (query.refuse !== undefined && typeof query.refuse !== 'boolean') say('"refuse" must be true or false');
  }
  return problems;
}

// How many questions each entry answers (graded 2), for every entry
export function coverage(queries, entries) {
  const counts = Object.fromEntries(entries.map((entry) => [entry.id, 0]));
  for (const query of queries) {
    for (const id of answersOf(query)) if (id in counts) counts[id] += 1;
  }
  return counts;
}

// ---------- Scoring ----------

const dcg = (grades) => grades.reduce((sum, grade, index) => sum + (2 ** grade - 1) / Math.log2(index + 2), 0);

// One search, scored. ranked: [{ id, score }] best first; passed: the ids sent to the prompt.
// A question is "correct" when an entry that answers it is passed (for a negative question: when
// nothing is passed). That is what the paired comparison counts.
export function scoreQuery(query, ranked, passed) {
  const ids = ranked.map((hit) => hit.id);
  const answers = answersOf(query);
  const negative = answers.length === 0;
  const grade = (id) => query.relevant?.[id] ?? 0;
  const firstRank = ids.findIndex((id) => answers.includes(id)) + 1 || null;
  const within = (k) => firstRank !== null && firstRank <= k;
  const ideal = dcg(Object.values(query.relevant ?? {}).sort((a, b) => b - a).slice(0, NDCG_DEPTH));
  const hitPassed = passed.some((id) => answers.includes(id));
  return {
    id: query.id,
    lang: query.lang,
    kind: query.kind,
    as: query.as,
    // Who wrote the question: the team, or Claude (who also wrote the glossary and the KB phrasings)
    author: query.source === 'team' ? 'team' : 'claude',
    negative,
    correct: negative ? passed.length === 0 : hitPassed,
    firstRank,
    hit1: within(1),
    hit3: within(3),
    hit5: within(5),
    hitPassed,
    // Multi-intent questions: did every answering entry reach the prompt
    allPassed: answers.length > 1 ? answers.every((id) => passed.includes(id)) : null,
    rr: within(MRR_DEPTH) ? 1 / firstRank : 0,
    ndcg: ideal ? dcg(ids.slice(0, NDCG_DEPTH).map(grade)) / ideal : null,
    precision: passed.length ? passed.filter((id) => grade(id) > 0).length / passed.length : null,
    passedCount: passed.length,
    passed,
    top: ranked.slice(0, 5),
  };
}

// ---------- Summing up ----------

export function mean(values) {
  const known = values.filter((value) => value !== null && value !== undefined);
  return known.length ? known.reduce((sum, value) => sum + Number(value), 0) / known.length : null;
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

// A run's numbers. Answer-finding measures count only questions with an answer; negatives are
// measured by how often nothing was passed.
export function summarize(results) {
  const positive = results.filter((result) => !result.negative);
  const negative = results.filter((result) => result.negative);
  const multi = positive.filter((result) => result.allPassed !== null);
  const times = results.map((result) => result.ms).filter((ms) => typeof ms === 'number');
  return {
    n: results.length,
    positives: positive.length,
    negatives: negative.length,
    correct: mean(results.map((result) => result.correct)),
    hit1: mean(positive.map((result) => result.hit1)),
    hit3: mean(positive.map((result) => result.hit3)),
    hit5: mean(positive.map((result) => result.hit5)),
    hitPassed: mean(positive.map((result) => result.hitPassed)),
    multi: multi.length,
    allPassed: mean(multi.map((result) => result.allPassed)),
    mrr: mean(positive.map((result) => result.rr)),
    ndcg: mean(positive.map((result) => result.ndcg)),
    precision: mean(positive.map((result) => result.precision)),
    passed: mean(results.map((result) => result.passedCount)),
    words: mean(results.map((result) => result.passedWords)),
    rejected: negative.length ? mean(negative.map((result) => result.passedCount === 0)) : null,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
  };
}

// The results split by one field (lang, kind or as), in first-seen order
export function groupResults(results, key) {
  const groups = new Map();
  for (const result of results) {
    if (!groups.has(result[key])) groups.set(result[key], []);
    groups.get(result[key]).push(result);
  }
  return groups;
}

// ---------- Comparing two runs ----------

// Exact two-sided McNemar test: b questions only one setup got right, c only the other
export function mcnemarExact(b, c) {
  const n = b + c;
  if (!n) return 1;
  let term = 0.5 ** n; // C(n, 0) / 2^n
  let tail = 0;
  for (let i = 0; i <= Math.min(b, c); i += 1) {
    if (i > 0) term = (term * (n - i + 1)) / i;
    tail += term;
  }
  return Math.min(1, 2 * tail);
}

// Which questions a setup fixed and broke compared with the baseline, on the same questions
export function compareRuns(base, other) {
  const before = new Map(base.map((result) => [result.id, result.correct]));
  const fixed = other.filter((result) => result.correct && before.get(result.id) === false).map((result) => result.id);
  const broken = other.filter((result) => !result.correct && before.get(result.id) === true).map((result) => result.id);
  return { fixed, broken, net: fixed.length - broken.length, p: mcnemarExact(fixed.length, broken.length) };
}
