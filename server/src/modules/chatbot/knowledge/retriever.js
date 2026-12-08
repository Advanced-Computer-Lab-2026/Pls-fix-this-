// Finds the knowledge-base entries closest to a student's question (RAG), only among the entries
// meant for their student type. It never fails a question: when Chroma isn't running, the index
// hasn't been built, the embedding model can't load or the packages aren't installed, it logs why
// and returns [], and the assistant answers without the knowledge base. After a failure it waits a
// minute before trying Chroma again, so a stopped server doesn't slow every question down.
import { chromaSettings, embedQuery, getChromaClient } from '../../../config/chatbot.js';
import { KB_RESULTS } from '../chatbot.rules.js';

const RETRY_AFTER_MS = 60 * 1000;
const HEARTBEAT_TIMEOUT_MS = 1500;
const SEARCH_TIMEOUT_MS = 10 * 1000; // the first search also loads the embedding model

let downUntil = 0;
let testRetriever = null;

// Tests answer with fixed entries (or none) instead of a Chroma server
export function setRetrieverForTests(fn) {
  testRetriever = fn;
}

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function search(question, studentType) {
  const client = await getChromaClient();
  await withTimeout(client.heartbeat(), HEARTBEAT_TIMEOUT_MS, 'Reaching Chroma');
  const collection = await client.getCollection({ name: chromaSettings().collection });
  const vector = await embedQuery(question);
  const result = await collection.query({
    queryEmbeddings: [vector],
    nResults: KB_RESULTS,
    where: { audience: { $in: [studentType, 'both'] } },
    include: ['documents', 'metadatas', 'distances'],
  });
  const documents = result.documents?.[0] ?? [];
  const metadatas = result.metadatas?.[0] ?? [];
  const distances = result.distances?.[0] ?? [];
  return documents
    .map((text, index) => ({
      title: metadatas[index]?.title ?? '',
      source: metadatas[index]?.source ?? '',
      distance: distances[index] ?? null,
      text,
    }))
    .filter((entry) => entry.text);
}

// [{ title, source, distance, text }], nearest first; [] when the knowledge base can't be used
export async function retrieveKnowledge(question, studentType) {
  if (testRetriever) return testRetriever(question, studentType);
  if (Date.now() < downUntil) return [];
  try {
    return await withTimeout(search(question, studentType), SEARCH_TIMEOUT_MS, 'Searching the knowledge base');
  } catch (err) {
    downUntil = Date.now() + RETRY_AFTER_MS;
    console.warn(
      `[chatbot] Answering without the knowledge base: ${err.message}. ` +
        'Start Chroma (npm run chroma) and build the index (npm run chatbot:index).'
    );
    return [];
  }
}
