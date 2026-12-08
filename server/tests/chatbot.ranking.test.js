// The knowledge-base search (knowledge/ranking.js and knowledge/retriever.js) with no Chroma and no
// model: Arabic normalisation, the glossary, follow-ups, BM25, the fusion, the choice of entries,
// and the retriever with Chroma replaced by a fake (setMeaningSearchForTests) over the real
// knowledge base: combining meaning and words, the words-only fallback, and student types.
import { after, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { FOLLOW_UP_MAX_WORDS, KB_MAX_RESULTS, KB_WORDS_ONLY_RESULTS, forAudience, lastUserMessage } from '../src/modules/chatbot/chatbot.rules.js';
import { loadKbEntries } from '../src/modules/chatbot/knowledge/kbEntries.js';
import {
  buildBm25,
  fuseScores,
  glossaryTerms,
  minMax,
  normalizeText,
  normalizedTokens,
  pickEntries,
  scoreBm25,
  stemArabic,
  withGlossary,
  withPreviousMessage,
} from '../src/modules/chatbot/knowledge/ranking.js';
import { retrieveKnowledge, setMeaningSearchForTests } from '../src/modules/chatbot/knowledge/retriever.js';

describe('text, the glossary and follow-ups', () => {
  it('normalises Arabic and keeps Franco-Arabic digits inside words', () => {
    assert.equal(normalizeText('أين الإشعارات؟'), 'اين الاشعارات');
    assert.equal(normalizeText('Ezay ADFA3 el extra-hours?'), 'ezay adfa3 el extra hours');
  });

  it('takes common Arabic prefixes off, but never below 3 letters', () => {
    assert.equal(stemArabic('المحفظه'), 'محفظه');
    assert.equal(stemArabic('والجدول'), 'جدول');
    assert.equal(stemArabic('بال'), 'بال');
    assert.equal(stemArabic('wallet'), 'wallet');
    assert.deepEqual(normalizedTokens('فين المحفظة؟'), ['فين', 'محفظه']);
  });

  it('adds the English words of Franco and Egyptian-Arabic words, and nothing for English', () => {
    assert.deepEqual(glossaryTerms('ezay adfa3 el extra hours?').split(' ').sort(), ['how', 'pay']);
    assert.deepEqual(glossaryTerms('فين المحفظة').split(' ').sort(), ['wallet', 'where']);
    assert.equal(glossaryTerms('where is my wallet'), '');
    assert.equal(withGlossary('where is my wallet'), 'where is my wallet');
    assert.equal(withGlossary('ezay adfa3'), 'ezay adfa3 how pay');
  });

  it('puts the previous message in front of a short question only', () => {
    assert.equal(withPreviousMessage('can I download it?', 'where is my transcript?', FOLLOW_UP_MAX_WORDS), 'where is my transcript? can I download it?');
    assert.equal(withPreviousMessage('how do I download my transcript as a PDF', 'hi', FOLLOW_UP_MAX_WORDS), 'how do I download my transcript as a PDF');
    assert.equal(withPreviousMessage('can I download it?', undefined, FOLLOW_UP_MAX_WORDS), 'can I download it?');
  });

  it("finds the student's previous question in the history", () => {
    const history = [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'answer' },
      { role: 'user', content: 'second' },
      { role: 'assistant', content: 'answer' },
    ];
    assert.equal(lastUserMessage(history), 'second');
    assert.equal(lastUserMessage([]), undefined);
  });
});

describe('BM25, the fusion and the choice of entries', () => {
  const docs = [
    { id: 'wallet', title: 'Your wallet', questions: ['top up'], body: 'The wallet balance and top ups.' },
    { id: 'grades', title: 'Grades', questions: ['gpa'], body: 'The grading scale.' },
    { id: 'login', title: 'Logging in', questions: [], body: 'Enter your email and password.' },
  ];

  it('scores the entry that has the words, and 0 for the others', () => {
    const scores = scoreBm25(buildBm25(docs), normalizedTokens('top up my wallet'));
    assert.ok(scores.get('wallet') > 0);
    assert.equal(scores.get('grades'), 0);
    assert.equal(scores.get('login'), 0);
  });

  it('scales scores to 0..1 and weighs meaning against words', () => {
    assert.deepEqual([...minMax(new Map([['a', 2], ['b', 4], ['c', 3]])).values()], [0, 1, 0.5]);
    assert.deepEqual([...minMax(new Map([['a', 1], ['b', 1]])).values()], [0, 0]);
    const fused = fuseScores(new Map([['a', 0.9], ['b', 0.5]]), new Map([['a', 0], ['b', 7]]), 0.7);
    assert.equal(fused.get('a'), 0.7);
    assert.ok(Math.abs(fused.get('b') - 0.3) < 1e-12);
    // An entry only one side knows gets 0 from the other
    assert.equal(fuseScores(new Map([['a', 1], ['b', 0]]), new Map([['c', 2], ['a', 0]]), 0.5).get('c'), 0.5);
  });

  it('sends up to k entries, only those within the margin of the best', () => {
    const ranked = [
      { id: 'a', relevance: 0.9 },
      { id: 'b', relevance: 0.87 },
      { id: 'c', relevance: 0.85 },
      { id: 'd', relevance: 0.89 },
    ];
    assert.deepEqual(pickEntries(ranked, { k: 5, margin: 0.04 }), ['a', 'b', 'd']);
    assert.deepEqual(pickEntries(ranked, { k: 2, margin: 0.04 }), ['a', 'b']);
    assert.deepEqual(pickEntries(ranked, { k: 5, minRelevance: 0.88 }), ['a', 'd']);
    // Without known similarities the margin can't apply
    assert.deepEqual(pickEntries([{ id: 'x', relevance: null }, { id: 'y', relevance: null }], { k: 5, margin: 0.04 }), ['x', 'y']);
  });
});

describe('the retriever, with Chroma replaced', () => {
  let entries;
  const cosinesFor = (studentType, chosen) =>
    new Map(entries.filter((entry) => forAudience(entry.audience, studentType)).map((entry) => [entry.id, chosen[entry.id] ?? 0.5]));

  beforeEach(async () => {
    entries ??= await loadKbEntries();
    mock.method(console, 'warn', () => {});
  });

  after(() => {
    setMeaningSearchForTests(null);
    mock.restoreAll();
  });

  it('combines meaning and words, and sends only the entries close to the best one', async () => {
    setMeaningSearchForTests((text, studentType) =>
      cosinesFor(studentType, {
        'advising:your-wallet-and-topping-it-up': 0.9,
        'advising:paying-now-wallet-or-card': 0.88,
        'advising:payment-history': 0.85,
      })
    );
    const found = await retrieveKnowledge('how do I top up my wallet', 'advising');
    assert.deepEqual(
      found.map((entry) => entry.title),
      ['Your wallet and topping it up', 'Paying now (wallet or card)']
    );
    assert.ok(Math.abs(found[0].distance - 0.1) < 1e-9);
    assert.ok(found[0].text.includes('Top up'));
    assert.ok(found.length <= KB_MAX_RESULTS);
  });

  it('searches a short follow-up with the previous question, and adds the glossary words', async () => {
    const searched = [];
    setMeaningSearchForTests((text, studentType) => {
      searched.push(text);
      return cosinesFor(studentType, {});
    });
    await retrieveKnowledge('can I download it?', 'advising', { previousQuestion: 'where is my transcript?' });
    await retrieveKnowledge('ezay adfa3', 'advising');
    await retrieveKnowledge('how do I download my transcript as a PDF', 'advising', { previousQuestion: 'hello' });
    assert.deepEqual(searched, ['where is my transcript? can I download it?', 'ezay adfa3 how pay', 'how do I download my transcript as a PDF']);
  });

  it('searches by words alone when Chroma fails, then leaves Chroma alone for a while', async () => {
    let calls = 0;
    setMeaningSearchForTests(() => {
      calls += 1;
      throw new Error('Chroma is down');
    });
    const found = await retrieveKnowledge('ezay a7ot flos fel wallet', 'advising');
    assert.ok(found.length > 0 && found.length <= KB_WORDS_ONLY_RESULTS);
    assert.ok(found.some((entry) => entry.title === 'Your wallet and topping it up'));
    assert.ok(found.every((entry) => entry.distance === null));
    await retrieveKnowledge('where is my transcript', 'advising');
    assert.equal(calls, 1);
  });

  it('never gives a normal student an entry for advising students', async () => {
    setMeaningSearchForTests(() => {
      throw new Error('Chroma is down');
    });
    const found = await retrieveKnowledge('how do I pay my extra hours bill from my wallet', 'normal');
    assert.ok(found.length > 0);
    assert.ok(found.every((entry) => entry.source !== 'advising.md'));
  });
});
