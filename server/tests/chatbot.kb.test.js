// Checks every entry of the assistant's knowledge base (src/modules/chatbot/knowledge/kb/*.md), with
// no Chroma and no model: the metadata is complete, every {{page:id}} and {{NAME}} resolves, no old
// {{APP_URL}} link is left, titles are unique, each file holds its own audience, and every entry fits
// the embedding model's input. The same checks run before `npm run chatbot:index` changes the index.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_KB_ENTRY_WORDS, countWords, kbEntryProblems, kbEntryText, parseKb } from '../src/modules/chatbot/chatbot.rules.js';
import { SITE_PAGES } from '../src/modules/chatbot/knowledge/sitePages.js';
import { kbValues } from '../src/modules/chatbot/knowledge/universityRules.js';

const KB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'chatbot', 'knowledge', 'kb');
const FILES = readdirSync(KB_DIR).filter((name) => name.endsWith('.md'));
const ENTRIES = FILES.flatMap((file) => parseKb(readFileSync(path.join(KB_DIR, file), 'utf8'), file));

// Which audience each file holds
const FILE_AUDIENCE = { 'common.md': 'both', 'advising.md': 'advising', 'normal.md': 'normal' };

describe('the knowledge base', () => {
  it('has the three files, each with entries', () => {
    assert.deepEqual(FILES.sort(), Object.keys(FILE_AUDIENCE).sort());
    for (const file of FILES) assert.ok(ENTRIES.some((entry) => entry.source === file), `${file} has no entries`);
  });

  it('has no entry with a problem (metadata, placeholders, length)', () => {
    const context = { pages: SITE_PAGES, constants: kbValues() };
    const problems = ENTRIES.flatMap((entry) =>
      kbEntryProblems(entry, context).map((problem) => `${entry.source} › ${entry.title}: ${problem}`)
    );
    assert.deepEqual(problems, []);
  });

  it('uses every title once', () => {
    const titles = ENTRIES.map((entry) => entry.title);
    assert.deepEqual(titles.filter((title, index) => titles.indexOf(title) !== index), []);
  });

  it('keeps each entry in the file of its audience', () => {
    for (const entry of ENTRIES) {
      assert.equal(entry.audience, FILE_AUDIENCE[entry.source], `${entry.source} › ${entry.title}`);
    }
  });

  it(`keeps every entry under ${MAX_KB_ENTRY_WORDS} words, so it fits the embedding model`, () => {
    const longest = Math.max(...ENTRIES.map((entry) => countWords(kbEntryText(entry))));
    assert.ok(longest <= MAX_KB_ENTRY_WORDS, `the longest entry has ${longest} words`);
  });

  it('never writes a path, a price or the probation GPA by hand', () => {
    for (const entry of ENTRIES) {
      assert.doesNotMatch(entry.body, /\]\(\/|(^|\s)\/[a-z-]+\/?(\s|$)/, `${entry.title} has a hand-written path`);
      assert.doesNotMatch(entry.body, /\b(800|1,?000|3\.70?)\b/, `${entry.title} has a hand-written number`);
    }
  });
});
