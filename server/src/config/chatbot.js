// The chatbot's outside services: the chat model (OpenRouter, through LangChain), the local embedding
// model (transformers.js) and the Chroma server that holds the knowledge base.
//
// Every library is loaded on first use (dynamic import), so the API starts even where they are not
// installed: the chatbot then answers 503 and the rest of the server works. The same goes for the
// keys: without OPENROUTER_API_KEY and CHATBOT_MODEL the chatbot answers 503 (like config/stripe.js).
import { AppError } from '../core/errors/AppError.js';

// e5 models need "query: " / "passage: " in front of the text (see embedQuery / embedPassages)
export const DEFAULT_EMBEDDING_MODEL = 'Xenova/multilingual-e5-small';
// The quantized model file (about 113 MB instead of 448 MB); the vectors are good enough for search
export const EMBEDDING_DTYPE = 'q8';
export const KB_COLLECTION = 'advisely-kb';
export const DEFAULT_CHROMA_URL = 'http://localhost:8000';

// Low temperature: the assistant explains facts, it doesn't write stories
const CHAT_TEMPERATURE = 0.2;
const CHAT_MAX_TOKENS = 1024;

// "@langchain/core/tools" -> "@langchain/core": the name Node puts in a missing-package error
const packageOf = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

// Imports an optional package, or answers 503 with what to install
export async function loadPackage(specifier) {
  try {
    return await import(specifier);
  } catch (err) {
    const name = packageOf(specifier);
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && String(err.message).includes(name)) {
      throw new AppError(503, `The assistant is not installed on this server (missing ${name}). Run npm install in server/.`);
    }
    throw err;
  }
}

// ---------- The chat model ----------

let chatModel = null;
let testChatModel = null;

export const isChatConfigured = () => Boolean(process.env.OPENROUTER_API_KEY && process.env.CHATBOT_MODEL);

// Created on first use and reused; tests can put a fake model in its place
export async function getChatModel() {
  if (testChatModel) return testChatModel;
  if (chatModel) return chatModel;
  if (!isChatConfigured()) throw new AppError(503, 'The assistant is not set up on this server yet');
  const { ChatOpenRouter } = await loadPackage('@langchain/openrouter');
  chatModel = new ChatOpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.CHATBOT_MODEL,
    temperature: CHAT_TEMPERATURE,
    maxTokens: CHAT_MAX_TOKENS,
  });
  return chatModel;
}

export function setChatModelForTests(model) {
  testChatModel = model;
  chatModel = null;
}

// The topic check before each question (agent/guardrails.js): the same model, asked for one word
// (ALLOW or BLOCK), with no randomness and no reasoning. A reasoning model (gpt-6-luna is one) first
// spends output tokens thinking: with a 16-token cap it never reached the word, and 123 of 131 checks
// came back empty (9 Dec 2026). Effort "none" makes it answer at once; the cap only bounds a model
// that reasons anyway (only the tokens written are paid)
const GUARD_TEMPERATURE = 0;
const GUARD_MAX_TOKENS = 256;
const GUARD_REASONING = { effort: 'none' };

let guardModel = null;
let testGuardModel = null;

export async function getGuardModel() {
  if (testGuardModel) return testGuardModel;
  if (guardModel) return guardModel;
  if (!isChatConfigured()) throw new AppError(503, 'The assistant is not set up on this server yet');
  const { ChatOpenRouter } = await loadPackage('@langchain/openrouter');
  guardModel = new ChatOpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.CHATBOT_MODEL,
    temperature: GUARD_TEMPERATURE,
    maxTokens: GUARD_MAX_TOKENS,
    modelKwargs: { reasoning: GUARD_REASONING },
  });
  return guardModel;
}

export function setGuardModelForTests(model) {
  testGuardModel = model;
  guardModel = null;
}

// ---------- The local embedding model ----------

let extractor = null; // a promise of the transformers.js pipeline, so parallel calls share one load

export const embeddingModelName = () => process.env.CHATBOT_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;

function getExtractor() {
  if (!extractor) {
    extractor = loadPackage('@huggingface/transformers').then(({ pipeline }) =>
      pipeline('feature-extraction', embeddingModelName(), { dtype: EMBEDDING_DTYPE })
    );
    // A failed load (no network on the first run, say) is tried again next time
    extractor.catch(() => {
      extractor = null;
    });
  }
  return extractor;
}

// Mean pooling + normalized vectors: what e5 was trained with, and what cosine distance expects.
// One text at a time: the quantized model's numbers for a text shift slightly (cosine ~0.998) with
// the other texts in its batch, so a batched entry's vector would depend on its neighbours, and
// editing one entry would move them all. Entries are few, so this costs about a second per index.
async function embed(texts) {
  const run = await getExtractor();
  const vectors = [];
  for (const text of texts) {
    const output = await run([text], { pooling: 'mean', normalize: true });
    vectors.push(output.tolist()[0]);
  }
  return vectors;
}

// Knowledge-base entries, when the index is built
export const embedPassages = (texts) => embed(texts.map((text) => `passage: ${text}`));

// A student's question, when searching
export async function embedQuery(text) {
  const [vector] = await embed([`query: ${text}`]);
  return vector;
}

// ---------- Chroma ----------

// CHROMA_URL split into what ChromaClient takes
export function chromaSettings() {
  const url = new URL(process.env.CHROMA_URL || DEFAULT_CHROMA_URL);
  const ssl = url.protocol === 'https:';
  return { host: url.hostname, port: Number(url.port) || (ssl ? 443 : 8000), ssl, collection: KB_COLLECTION };
}

export async function getChromaClient() {
  const { ChromaClient } = await loadPackage('chromadb');
  const { host, port, ssl } = chromaSettings();
  return new ChromaClient({ host, port, ssl });
}
