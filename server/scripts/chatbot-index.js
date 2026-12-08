// `npm run chatbot:index`: builds the assistant's knowledge base in Chroma from
// src/modules/chatbot/knowledge/kb/*.md. Run it after editing the knowledge base or changing
// CHATBOT_EMBEDDING_MODEL. Needs a running Chroma server (`npm run chroma`, in another terminal).
//
// 1. Reads every kb/*.md file into entries and checks them (loadKbEntries): if any entry is invalid
//    it stops with the list of problems and nothing is changed.
// 2. Fills the {{page:id}} and {{NAME}} placeholders from the site map and the code's rules.
// 3. Embeds each entry with the local model (downloaded once, about 113 MB, on the first run).
// 4. Replaces the whole collection, so a removed entry disappears too.
import 'dotenv/config';
import { chromaSettings, embedPassages, embeddingModelName, getChromaClient } from '../src/config/chatbot.js';
import { kbEntryText } from '../src/modules/chatbot/chatbot.rules.js';
import { loadKbEntries } from '../src/modules/chatbot/knowledge/kbEntries.js';

async function main() {
  // What the assistant reads (links and values filled in) and what is embedded (title and questions first)
  let resolved;
  try {
    resolved = await loadKbEntries();
  } catch (err) {
    if (!err.problems) throw err;
    console.error(`The knowledge base has problems; the index was not changed:\n${err.problems.map((line) => `  ${line}`).join('\n')}`);
    process.exit(1);
  }

  const { host, port, collection: name } = chromaSettings();
  console.log(`Connecting to Chroma at ${host}:${port}…`);
  const client = await getChromaClient();
  await client.heartbeat();

  console.log(`Embedding ${resolved.length} entries with ${embeddingModelName()} (the first run downloads the model)…`);
  const embeddings = await embedPassages(resolved.map(kbEntryText));

  // Start from an empty collection, so entries removed from the files are gone from the index too
  try {
    await client.deleteCollection({ name });
  } catch {
    // It didn't exist yet
  }
  const collection = await client.getOrCreateCollection({
    name,
    // The embeddings are made here, so Chroma needs no embedding function of its own
    embeddingFunction: null,
    configuration: { hnsw: { space: 'cosine' } },
    metadata: { embeddingModel: embeddingModelName(), builtAt: new Date().toISOString() },
  });
  await collection.add({
    ids: resolved.map((entry) => entry.id),
    embeddings,
    documents: resolved.map((entry) => entry.body),
    metadatas: resolved.map((entry) => ({
      title: entry.title,
      audience: entry.audience,
      pages: entry.pages.join(','),
      source: entry.source,
    })),
  });

  const counts = resolved.reduce((sum, entry) => ({ ...sum, [entry.audience]: (sum[entry.audience] ?? 0) + 1 }), {});
  console.log(`Done: "${name}" holds ${resolved.length} entries (${JSON.stringify(counts)}).`);
}

main().catch((err) => {
  console.error(`Indexing failed: ${err.message}`);
  if (/ECONNREFUSED|fetch failed|Failed to connect/i.test(err.message)) {
    console.error('Is Chroma running? Start it in another terminal with: npm run chroma');
  }
  process.exit(1);
});
