// The knowledge base (kb/*.md) read from disk: every entry, checked, with its {{page:id}} links and
// {{NAME}} values filled in, and its id. The indexer embeds these entries and the retrieval
// benchmark (scripts/retrieval-bench.js) searches them, so both always see the same text.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kbEntryId, kbEntryProblems, parseKb, resolvePlaceholders } from '../chatbot.rules.js';
import { SITE_PAGES } from './sitePages.js';
import { kbValues } from './universityRules.js';

export const KB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'kb');

// What the placeholders are filled from (read on each call, so OTP settings from the environment apply)
export const kbContext = () => ({ pages: SITE_PAGES, constants: kbValues() });

// Every entry of every kb/*.md file as written (placeholders not filled in), files in name order
export async function readKbEntries(dir = KB_DIR) {
  const files = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort();
  const entries = [];
  for (const file of files) entries.push(...parseKb(await readFile(path.join(dir, file), 'utf8'), file));
  return entries;
}

// Everything that keeps the knowledge base out of the index, one line per problem; [] when none
export function kbProblems(entries, context = kbContext()) {
  const problems = entries.flatMap((entry) =>
    kbEntryProblems(entry, context).map((problem) => `${entry.source} › "${entry.title}": ${problem}`)
  );
  const titles = entries.map((entry) => entry.title);
  titles
    .filter((title, index) => titles.indexOf(title) !== index)
    .forEach((title) => problems.push(`"${title}" is used twice`));
  return problems;
}

// The entries ready to embed and to show: checked, placeholders filled in, each with its id.
// Throws (with err.problems) when any entry is invalid.
export async function loadKbEntries(dir = KB_DIR) {
  const entries = await readKbEntries(dir);
  const context = kbContext();
  const problems = kbProblems(entries, context);
  if (problems.length) {
    const err = new Error(`The knowledge base has problems:\n  ${problems.join('\n  ')}`);
    err.problems = problems;
    throw err;
  }
  return entries.map((entry) => ({ ...entry, id: kbEntryId(entry), body: resolvePlaceholders(entry.body, context) }));
}
