// The retrieval benchmark's own logic (scripts/retrieval-bench/metrics.js), and its labelled
// questions checked against the real knowledge base, with no model and no Chroma: every label
// names an entry the student may get, no question copies a knowledge-base question line, and
// every entry answers at least two questions. A knowledge-base edit that renames an entry fails
// here until the labels follow.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kbEntryId } from '../src/modules/chatbot/chatbot.rules.js';
import { loadKbEntries } from '../src/modules/chatbot/knowledge/kbEntries.js';
import { SITE_PAGES } from '../src/modules/chatbot/knowledge/sitePages.js';
import {
  compareRuns,
  copiedQuestion,
  coverage,
  mcnemarExact,
  normalizeForMatch,
  percentile,
  queryProblems,
  scoreQuery,
  summarize,
} from '../scripts/retrieval-bench/metrics.js';

const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'retrieval-bench');
const readQueries = (file) => JSON.parse(readFileSync(path.join(BENCH_DIR, file), 'utf8')).queries;

const ENTRIES = [
  { id: 'common:a', audience: 'both', questions: ['how do I log out of the website'] },
  { id: 'advising:b', audience: 'advising', questions: ['top up'] },
  { id: 'normal:c', audience: 'normal', questions: [] },
];
const query = (fields) => ({ id: 'q1', q: 'something', as: 'advising', lang: 'en', kind: 'paraphrase', relevant: { 'common:a': 2 }, ...fields });

describe('kbEntryId', () => {
  it('joins the file and a slug of the title', () => {
    assert.equal(kbEntryId({ source: 'advising.md', title: "Why you can't see your schedule yet" }), 'advising:why-you-can-t-see-your-schedule-yet');
  });
});

describe('spotting copied questions', () => {
  it('unifies Arabic letter variants, diacritics and punctuation', () => {
    assert.equal(normalizeForMatch('أين  الإشعارات؟'), 'اين الاشعارات');
    assert.equal(normalizeForMatch('Where is MY wallet?!'), 'where is my wallet');
  });

  it('finds the same text, or a contained line of 4+ words', () => {
    assert.equal(copiedQuestion('How do I log out of the website?', ['how do I log out of the website']), 'how do I log out of the website');
    assert.equal(copiedQuestion('so how do I log out of the website now', ['how do I log out of the website']), 'how do I log out of the website');
    assert.equal(copiedQuestion('top up', ['top up']), 'top up');
  });

  it('allows a short line inside a longer question', () => {
    assert.equal(copiedQuestion('how do I top up my wallet', ['top up']), null);
  });
});

describe('checking the labelled questions', () => {
  const check = (queries) => queryProblems(queries, { entries: ENTRIES, pages: SITE_PAGES });

  it('accepts a valid question', () => {
    assert.deepEqual(check([query()]), []);
  });

  it('rejects unknown entries and entries of the other student type', () => {
    const problems = check([query({ relevant: { 'common:x': 2, 'normal:c': 1 } })]);
    assert.ok(problems.some((line) => line.includes('unknown entry "common:x"')));
    assert.ok(problems.some((line) => line.includes('"normal:c" is for normal students')));
  });

  it('checks each kind needs what it needs', () => {
    assert.ok(check([query({ kind: 'negative' })]).some((line) => line.includes('negative')));
    assert.ok(check([query({ kind: 'follow-up' })]).some((line) => line.includes('previous')));
    assert.ok(check([query({ kind: 'this-page' })]).some((line) => line.includes('pagePath')));
    assert.ok(check([query({ kind: 'multi-intent' })]).some((line) => line.includes('multi-intent')));
    assert.ok(check([query({ relevant: { 'common:a': 1 } })]).some((line) => line.includes('graded 2')));
  });

  it('rejects a test question copying the knowledge base, but not a team or dev question', () => {
    const copy = query({ q: 'How do I log out of the website?', set: 'test' });
    assert.ok(check([copy]).some((line) => line.includes('copies')));
    assert.deepEqual(check([{ ...copy, source: 'team' }]), []);
    assert.deepEqual(check([{ ...copy, set: 'dev' }]), []);
  });

  it('rejects a page the student type cannot open, and repeated ids', () => {
    assert.ok(check([query({ pagePath: '/schedule/swap-groups' })]).some((line) => line.includes('is not a page')));
    assert.deepEqual(check([query({ pagePath: '/payment-requests' })]), []);
    assert.ok(check([query(), query()]).some((line) => line.includes('used twice')));
  });
});

describe('scoring a search', () => {
  const labelled = query({ relevant: { 'common:a': 2, 'advising:b': 1 } });
  const ranked = [{ id: 'advising:b' }, { id: 'x' }, { id: 'common:a' }, { id: 'y' }];

  it('finds the first answering entry and the measures around it', () => {
    const result = scoreQuery(labelled, ranked, ['advising:b', 'x', 'common:a']);
    assert.equal(result.firstRank, 3);
    assert.equal(result.hit1, false);
    assert.equal(result.hit3, true);
    assert.equal(result.hitPassed, true);
    assert.equal(result.correct, true);
    assert.equal(result.rr, 1 / 3);
    assert.equal(result.precision, 2 / 3);
    // DCG of grades [1, 0, 2] over the ideal [2, 1]
    const dcg = 1 + 3 / Math.log2(4);
    const ideal = 3 + 1 / Math.log2(3);
    assert.ok(Math.abs(result.ndcg - dcg / ideal) < 1e-12);
  });

  it('counts a miss when no answering entry is passed', () => {
    const result = scoreQuery(labelled, ranked, ['advising:b']);
    assert.equal(result.hitPassed, false);
    assert.equal(result.correct, false);
  });

  it('counts a negative question right only when nothing is passed', () => {
    const negative = query({ kind: 'negative', relevant: {} });
    assert.equal(scoreQuery(negative, ranked, []).correct, true);
    assert.equal(scoreQuery(negative, ranked, ['x']).correct, false);
  });

  it('needs every answering entry for a multi-intent question', () => {
    const multi = query({ kind: 'multi-intent', relevant: { 'common:a': 2, 'advising:b': 2 } });
    assert.equal(scoreQuery(multi, ranked, ['common:a']).allPassed, false);
    assert.equal(scoreQuery(multi, ranked, ['common:a', 'advising:b']).allPassed, true);
  });
});

describe('summing up and comparing runs', () => {
  it('summarises answer-finding apart from negatives', () => {
    const results = [
      { negative: false, correct: true, hit1: true, hit3: true, hit5: true, hitPassed: true, allPassed: null, rr: 1, ndcg: 1, precision: 1, passedCount: 3, passedWords: 300, ms: 1 },
      { negative: false, correct: false, hit1: false, hit3: false, hit5: false, hitPassed: false, allPassed: null, rr: 0, ndcg: 0, precision: 0, passedCount: 3, passedWords: 300, ms: 3 },
      { negative: true, correct: false, hit1: false, hit3: false, hit5: false, hitPassed: false, allPassed: null, rr: 0, ndcg: null, precision: 0, passedCount: 3, passedWords: 300, ms: 2 },
    ];
    const summary = summarize(results);
    assert.equal(summary.hitPassed, 0.5);
    assert.equal(summary.mrr, 0.5);
    assert.equal(summary.rejected, 0);
    assert.equal(summary.p50, 2);
  });

  it('runs an exact two-sided McNemar test', () => {
    assert.equal(mcnemarExact(0, 0), 1);
    assert.equal(mcnemarExact(5, 0), 0.0625);
    assert.equal(mcnemarExact(0, 5), 0.0625);
    assert.equal(mcnemarExact(3, 3), 1);
  });

  it('lists the questions fixed and broken', () => {
    const base = [{ id: 'a', correct: false }, { id: 'b', correct: true }, { id: 'c', correct: true }];
    const other = [{ id: 'a', correct: true }, { id: 'b', correct: false }, { id: 'c', correct: true }];
    const { fixed, broken, net } = compareRuns(base, other);
    assert.deepEqual(fixed, ['a']);
    assert.deepEqual(broken, ['b']);
    assert.equal(net, 0);
  });

  it('takes percentiles by rank', () => {
    assert.equal(percentile([5, 1, 3, 2, 4], 50), 3);
    assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
    assert.equal(percentile([], 50), null);
  });
});

describe('the benchmark questions', () => {
  it('are valid against the real knowledge base and cover every entry twice', async () => {
    const entries = await loadKbEntries();
    const inSet = (file, set) => readQueries(file).map((item) => ({ ...item, set }));
    const team = inSet('queries.team.json', 'test').filter((item) => item.relevant !== undefined);
    const queries = [...inSet('queries.dev.json', 'dev'), ...inSet('queries.test.json', 'test'), ...team];
    assert.deepEqual(queryProblems(queries, { entries, pages: SITE_PAGES }), []);
    const counts = coverage(queries, entries);
    assert.deepEqual(
      Object.entries(counts).filter(([, n]) => n < 2).map(([id]) => id),
      []
    );
  });
});
