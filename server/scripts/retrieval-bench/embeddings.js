// Models for the retrieval benchmark: embedders with an on-disk cache (server/.bench-cache/,
// git-ignored, so a run only embeds text it hasn't seen) and cross-encoder rerankers.
//
// The production embedder (spec null) calls the functions the assistant uses (config/chatbot.js:
// same model, same "passage: " / "query: " prefixes, same pooling), so B0 measures what the
// assistant really searches with. Other embedders (experiment E4) load their model directly.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EMBEDDING_DTYPE, embedPassages, embedQuery, embeddingModelName, loadPackage } from '../../src/config/chatbot.js';

// spec: null for production, or { model, dtype, query: prefix, passage: prefix, pooling }
export function createEmbedder(cacheDir, spec = null) {
  const model = spec?.model ?? embeddingModelName();
  const dtype = spec?.dtype ?? EMBEDDING_DTYPE;
  const file = path.join(cacheDir, `embeddings-${model.replace(/[^a-z0-9]+/gi, '-')}-${dtype}.json`);
  const key = (kind, text) => createHash('sha256').update(`${kind}\n${text}`).digest('hex');
  let store = null;
  let changed = false;
  let extractor = null;
  // Time spent computing embeddings (not reading the cache), so the runner can leave it out of a
  // setup's search time whether or not this run found the text cached
  let spentMs = 0;
  const timed = async (work) => {
    const start = performance.now();
    try {
      return await work();
    } finally {
      spentMs += performance.now() - start;
    }
  };

  // One text at a time, like config/chatbot.js: a quantized model's vector for a text shifts with
  // the other texts in its batch
  async function own(texts) {
    extractor ??= loadPackage('@huggingface/transformers').then(({ pipeline }) => pipeline('feature-extraction', model, { dtype }));
    const run = await extractor;
    const vectors = [];
    for (const text of texts) {
      const output = await run([text], { pooling: spec.pooling ?? 'mean', normalize: true });
      vectors.push(output.tolist()[0]);
    }
    return vectors;
  }
  const passageFn = spec ? (texts) => own(texts.map((text) => `${spec.passage ?? ''}${text}`)) : embedPassages;
  const queryFn = spec ? async (text) => (await own([`${spec.query ?? ''}${text}`]))[0] : embedQuery;

  async function load() {
    if (!store) {
      try {
        store = JSON.parse(await readFile(file, 'utf8'));
      } catch {
        store = {};
      }
    }
    return store;
  }

  return {
    model,
    dtype,
    get spentMs() {
      return spentMs;
    },

    // Knowledge-base text, embedded with the same function as the indexer (one text at a time)
    async passages(texts) {
      const cache = await load();
      const missing = [...new Set(texts.filter((text) => !cache[key('passage', text)]))];
      if (missing.length) {
        const vectors = await timed(() => passageFn(missing));
        missing.forEach((text, index) => {
          cache[key('passage', text)] = vectors[index];
        });
        changed = true;
      }
      return texts.map((text) => cache[key('passage', text)]);
    },

    // A student's question (or any text embedded as one), on its own like the retriever does
    async query(text) {
      const cache = await load();
      const id = key('query', text);
      if (!cache[id]) {
        cache[id] = await timed(() => queryFn(text));
        changed = true;
      }
      return cache[id];
    },

    // Milliseconds per question for fresh (uncached) query embeddings: the cost the cache hides
    async timeFreshQueries(texts) {
      const times = [];
      for (const text of texts) {
        const start = performance.now();
        await queryFn(text);
        times.push(performance.now() - start);
      }
      return times;
    },

    async save() {
      if (!changed) return;
      await mkdir(cacheDir, { recursive: true });
      await writeFile(file, JSON.stringify(store));
      changed = false;
    },
  };
}

// A cross-encoder: reads the question and an entry together and scores how well they match.
// spec: { model, dtype, file } (file: the ONNX file name in the repo's onnx/ folder, without .onnx,
// for repos whose files don't follow transformers.js names). Not cached: its time is part of the
// setup's search time.
export function createReranker(spec) {
  let loaded = null;
  async function load() {
    loaded ??= loadPackage('@huggingface/transformers').then(async ({ AutoTokenizer, AutoModelForSequenceClassification }) => ({
      tokenizer: await AutoTokenizer.from_pretrained(spec.model),
      model: await AutoModelForSequenceClassification.from_pretrained(spec.model, {
        dtype: spec.dtype ?? 'q8',
        ...(spec.file ? { model_file_name: spec.file } : {}),
      }),
    }));
    return loaded;
  }
  return {
    model: spec.model,
    // One score per document, higher = better match
    async score(question, documents) {
      const { tokenizer, model } = await load();
      const inputs = tokenizer(Array(documents.length).fill(question), { text_pair: documents, padding: true, truncation: true });
      const { logits } = await model(inputs);
      return logits.tolist().map((row) => row[0]);
    },
  };
}
