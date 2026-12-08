// `npm run chatbot:index`: builds the assistant's knowledge base in Chroma from
// src/modules/chatbot/knowledge/kb/*.md. Run it after editing the knowledge base or changing
// CHATBOT_EMBEDDING_MODEL. Needs a running Chroma server (`npm run chroma`, in another terminal).
//
// 1. Reads every kb/*.md file and splits it into entries (parseKb).
// 2. Stops with a list of problems if any entry is invalid (kbEntryProblems): nothing is changed.
// 3. Fills the {{page:id}} and {{NAME}} placeholders from the site map and the code's rules.
// 4. Embeds each entry with the local model (downloaded once, about 113 MB, on the first run).
// 5. Replaces the whole collection, so a removed entry disappears too.
import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromaSettings, embedPassages, embeddingModelName, getChromaClient } from '../src/config/chatbot.js';
import { kbEntryProblems, kbEntryText, parseKb, resolvePlaceholders } from '../src/modules/chatbot/chatbot.rules.js';
import { SITE_PAGES } from '../src/modules/chatbot/knowledge/sitePages.js';
import { kbValues } from '../src/modules/chatbot/knowledge/universityRules.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KB_DIR = path.join(serverDir, 'src', 'modules', 'chatbot', 'knowledge', 'kb');

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function readEntries() {
  const files = (await readdir(KB_DIR)).filter((name) => name.endsWith('.md')).sort();
  const entries = [];
  for (const file of files) entries.push(...parseKb(await readFile(path.join(KB_DIR, file), 'utf8'), file));
  return entries;
}

async function main() {
  const entries = await readEntries();
  const context = { pages: SITE_PAGES, constants: kbValues() };

  const problems = entries.flatMap((entry) =>
    kbEntryProblems(entry, context).map((problem) => `  ${entry.source} › "${entry.title}": ${problem}`)
  );
  const titles = entries.map((entry) => entry.title);
  titles
    .filter((title, index) => titles.indexOf(title) !== index)
    .forEach((title) => problems.push(`  "${title}" is used twice`));
  if (problems.length) {
    console.error(`The knowledge base has problems; the index was not changed:\n${problems.join('\n')}`);
    process.exit(1);
  }

  // What the assistant reads (links and values filled in) and what is embedded (title and questions first)
  const resolved = entries.map((entry) => ({ ...entry, body: resolvePlaceholders(entry.body, context) }));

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
    ids: resolved.map((entry) => `${entry.source.replace(/\.md$/, '')}:${slug(entry.title)}`),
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
