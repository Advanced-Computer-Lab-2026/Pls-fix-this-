// Finds the knowledge-base entries closest to a student's question (RAG), only among the entries
// meant for their student type. Hybrid search, chosen by measurement (docs/CHATBOT_RETRIEVAL_EVAL.md):
//   1. The text searched: the question, with the student's previous message in front when the
//      question is short (FOLLOW_UP_MAX_WORDS), and the glossary's English words for Franco and
//      Egyptian-Arabic words (knowledge/ranking.js).
//   2. Meaning: Chroma's cosine similarity for every entry of the student's type.
//   3. Words: BM25 over the same knowledge base (kb/*.md, read once per process).
//   4. Both scaled to 0..1 and combined (KB_DENSE_WEIGHT); up to KB_MAX_RESULTS entries, only those
//      within KB_MARGIN cosine of the best one.
// It never fails a question. Without Chroma (stopped, no index, the embedding model not loading, the
// packages not installed) it searches by words alone, logs why, and waits a minute before trying
// Chroma again. Only when the knowledge base can't be read at all does it return [].
import { chromaSettings, embedQuery, getChromaClient } from '../../../config/chatbot.js';
import {
  FOLLOW_UP_MAX_WORDS,
  KB_DENSE_WEIGHT,
  KB_MARGIN,
  KB_MAX_RESULTS,
  KB_WORDS_ONLY_RESULTS,
  forAudience,
} from '../chatbot.rules.js';
import { loadKbEntries } from './kbEntries.js';
import {
  buildBm25,
  fuseScores,
  normalizedTokens,
  pickEntries,
  rankIds,
  scoreBm25,
  withGlossary,
  withPreviousMessage,
} from './ranking.js';

const RETRY_AFTER_MS = 60 * 1000;
const HEARTBEAT_TIMEOUT_MS = 1500;
const SEARCH_TIMEOUT_MS = 10 * 1000; // the first search also loads the embedding model

let downUntil = 0;
let lexical = null; // a promise of { byId, bm25 }, built on first use
let testRetriever = null;
let testMeaning = null;

// Tests answer with fixed entries (or none) instead of searching
export function setRetrieverForTests(fn) {
  testRetriever = fn;
}

// Tests replace Chroma: fn(text, studentType) -> Map entry id -> cosine similarity, or throws
export function setMeaningSearchForTests(fn) {
  testMeaning = fn;
  downUntil = 0;
}

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The knowledge base for the words search: the same entries the index was built from
function getLexical() {
  if (!lexical) {
    lexical = loadKbEntries().then((entries) => ({
      byId: new Map(entries.map((entry) => [entry.id, entry])),
      bm25: buildBm25(entries, { tokens: normalizedTokens }),
    }));
    // A failed read is tried again next time
    lexical.catch(() => {
      lexical = null;
    });
  }
  return lexical;
}

// Words: Map entry id -> BM25 score, for the entries of this student type; null when unavailable
async function searchWords(text, studentType) {
  try {
    const { byId, bm25 } = await getLexical();
    const scores = new Map([...scoreBm25(bm25, normalizedTokens(text))].filter(([id]) => forAudience(byId.get(id).audience, studentType)));
    return { byId, scores };
  } catch (err) {
    console.warn(`[chatbot] The knowledge base could not be read for the words search: ${err.message}`);
    return null;
  }
}

// Chroma: every entry of this student type with its cosine similarity and stored text
async function searchChroma(text, studentType) {
  const client = await getChromaClient();
  await withTimeout(client.heartbeat(), HEARTBEAT_TIMEOUT_MS, 'Reaching Chroma');
  const collection = await client.getCollection({ name: chromaSettings().collection });
  const vector = await embedQuery(text);
  const result = await collection.query({
    queryEmbeddings: [vector],
    // Every entry: both scores must be known for every candidate before they are combined
    nResults: Math.max(1, await collection.count()),
    where: { audience: { $in: [studentType, 'both'] } },
    include: ['documents', 'metadatas', 'distances'],
  });
  const ids = result.ids?.[0] ?? [];
  const documents = result.documents?.[0] ?? [];
  const metadatas = result.metadatas?.[0] ?? [];
  const distances = result.distances?.[0] ?? [];
  const cosines = new Map();
  const stored = new Map();
  ids.forEach((id, index) => {
    if (typeof distances[index] !== 'number') return;
    cosines.set(id, 1 - distances[index]);
    stored.set(id, { title: metadatas[index]?.title ?? '', source: metadatas[index]?.source ?? '', body: documents[index] ?? '' });
  });
  return { cosines, stored };
}

// Meaning: Map entry id -> cosine similarity (and Chroma's copy of each entry); null when Chroma
// can't be used, which pauses Chroma for a minute
async function searchMeaning(text, studentType) {
  if (Date.now() < downUntil) return null;
  const search = testMeaning
    ? async () => ({ cosines: await testMeaning(text, studentType), stored: new Map() })
    : () => searchChroma(text, studentType);
  try {
    return await withTimeout(search(), SEARCH_TIMEOUT_MS, 'Searching the knowledge base');
  } catch (err) {
    downUntil = Date.now() + RETRY_AFTER_MS;
    console.warn(
      `[chatbot] Searching the knowledge base by words only: ${err.message}. ` +
        'Start Chroma (npm run chroma) and build the index (npm run chatbot:index).'
    );
    return null;
  }
}

// [{ title, source, distance, text }], best first; [] when the knowledge base can't be used.
// previousQuestion: the student's message before this one, for short follow-up questions.
export async function retrieveKnowledge(question, studentType, { previousQuestion } = {}) {
  if (testRetriever) return testRetriever(question, studentType, { previousQuestion });

  const text = withGlossary(withPreviousMessage(question, previousQuestion, FOLLOW_UP_MAX_WORDS));
  const [words, meaning] = await Promise.all([searchWords(text, studentType), searchMeaning(text, studentType)]);

  let ids;
  if (meaning?.cosines.size) {
    const scores = words ? fuseScores(meaning.cosines, words.scores, KB_DENSE_WEIGHT) : meaning.cosines;
    const ranked = rankIds(scores).map((id) => ({ id, relevance: meaning.cosines.get(id) ?? null }));
    ids = pickEntries(ranked, { k: KB_MAX_RESULTS, margin: KB_MARGIN });
  } else if (words) {
    ids = rankIds(new Map([...words.scores].filter(([, score]) => score > 0))).slice(0, KB_WORDS_ONLY_RESULTS);
  } else {
    return [];
  }

  // The text the assistant reads: the knowledge base on disk, else Chroma's copy
  return ids
    .map((id) => {
      const entry = words?.byId.get(id) ?? meaning?.stored.get(id);
      if (!entry) return null;
      const cosine = meaning?.cosines.get(id);
      return { title: entry.title, source: entry.source, distance: typeof cosine === 'number' ? 1 - cosine : null, text: entry.body };
    })
    .filter((entry) => entry?.text);
}
