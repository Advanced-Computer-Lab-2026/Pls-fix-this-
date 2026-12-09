// Pure pieces of the knowledge-base search (knowledge/retriever.js), chosen by measurement in
// docs/CHATBOT_RETRIEVAL_EVAL.md: Arabic normalisation, the Franco/Egyptian-Arabic glossary, BM25,
// the dense + BM25 fusion and the rule that picks the entries sent to the prompt. No model, no
// files: the retrieval benchmark (scripts/retrieval-bench/) uses the same functions.

// ---------- Text ----------

const ARABIC_DIACRITICS = /[ً-ْٰـ]/g;

// Lower case, Arabic letter variants unified (أإآ→ا, ة→ه, ى→ي), diacritics and tatweel removed,
// punctuation to spaces. Digits stay inside words: Franco-Arabic writes letters with them (adfa3).
export function normalizeText(text = '') {
  return String(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ARABIC_PREFIXES = ['وبال', 'وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ب', 'ل'];
const ARABIC_WORD = /^[ء-ي]+$/;

// A light Arabic stem: common prefixes (و, ال, بال, لل…) off, while 3 letters or more remain
export function stemArabic(token) {
  if (!ARABIC_WORD.test(token)) return token;
  for (const prefix of ARABIC_PREFIXES) {
    if (token.startsWith(prefix) && token.length - prefix.length >= 3) return token.slice(prefix.length);
  }
  return token;
}

// The words BM25 compares: normalised, Arabic lightly stemmed
export const normalizedTokens = (text = '') => normalizeText(text).split(' ').filter(Boolean).map(stemArabic);

// The text searched for: the question, with the student's previous message in front when the
// question is too short to stand alone ("can I download it?"). Longer questions stand alone.
export function withPreviousMessage(question, previous, maxWords) {
  const words = String(question).split(/\s+/).filter(Boolean).length;
  return previous && words < maxWords ? `${previous} ${question}` : question;
}

// ---------- Glossary ----------

// Franco-Arabic and Egyptian-Arabic words students use, with the English words the knowledge base
// uses for them. The English words are added to the question before it is embedded and searched,
// which lifted Franco-Arabic questions from 61% to 88% on the dev set. Keys are matched after
// normalizeText and Arabic stemming. To add a word: add it here, then run npm run chatbot:bench.
export const GLOSSARY = {
  // question words
  ezay: 'how', ezzay: 'how', izay: 'how', ezai: 'how', ازاي: 'how',
  fein: 'where', feen: 'where', fen: 'where', فين: 'where',
  leh: 'why', leih: 'why', ليه: 'why',
  emta: 'when', imta: 'when', امتي: 'when',
  meen: 'who', مين: 'who',
  kam: 'how many how much', كام: 'how many how much',
  // money
  adfa3: 'pay', edfa3: 'pay', dafa3: 'pay', dafa3t: 'paid', dafa3thash: 'pay unpaid', tedfa3: 'pay', ادفع: 'pay', دفع: 'pay payment',
  flos: 'money', felos: 'money', فلوس: 'money refund',
  محفظه: 'wallet', اشحن: 'top up wallet', شحن: 'top up',
  قسط: 'installment', اقسط: 'installment', القسط: 'installment',
  ايصال: 'receipt', مدفوعات: 'payments history', بطاقه: 'card', فيزا: 'visa card',
  // studies
  sa3a: 'hour hours', sa3at: 'hours', sa3aat: 'hours', ساعه: 'hour', ساعات: 'hours',
  madda: 'course', mada: 'course', mawad: 'courses', mawaad: 'courses', madten: 'two courses failed',
  ماده: 'course', مواد: 'courses',
  darajat: 'grades', daragat: 'grades', درجات: 'grades', معدل: 'gpa',
  egbari: 'mandatory', egbareya: 'mandatory', اجباري: 'mandatory',
  e3ada: 'makeup exam', natiga: 'result', natiget: 'result',
  امتحان: 'exam', اتخرج: 'graduate', تخرج: 'graduation', هتخرج: 'graduate',
  بكالوريوس: 'bachelor project', انذار: 'probation warning', مرشد: 'advisor', ادفايزر: 'advisor',
  // schedule
  gadwal: 'schedule timetable', gdwal: 'schedule', جدول: 'schedule timetable', جدولي: 'schedule',
  محاضرات: 'lectures', سكشن: 'tutorial', لاب: 'lab', ترم: 'term',
  ma3ad: 'deadline date time', me3ad: 'date time', maw3ed: 'date', معاد: 'time slot deadline', موعد: 'deadline date',
  akher: 'last deadline', اخر: 'last deadline',
  agaza: 'day off', ajaza: 'day off', egaza: 'day off', اجازه: 'day off',
  a8ayar: 'change', aghayar: 'change', a8ayyar: 'change', a3ayar: 'change', اغير: 'change', تغيير: 'change',
  tabdeel: 'swap', تبديل: 'swap', انقل: 'move swap', جروب: 'group',
  // actions and states
  a2dar: 'can', momken: 'can', ينفع: 'can',
  a5od: 'take', a5ud: 'take', a5tar: 'choose select', asheel: 'remove', اشيل: 'remove',
  a7ot: 'put add', a7ammel: 'download', اطبع: 'print', طباعه: 'print',
  zyada: 'extra more', zeyada: 'extra', زياده: 'extra',
  tany: 'another again', tani: 'another again', تاني: 'another again',
  fadi: 'empty', bayen: 'showing visible', fata7: 'reopened opened', shaghal: 'working',
  zorar: 'button', fesel: 'failed', فشل: 'failed', rafad: 'rejected declined', rafadet: 'rejected declined',
  gali: 'received got', جالي: 'received got', et7awelt: 'became moved',
  shasha: 'screen', noraha: 'bright light', nour: 'bright light',
  نهائي: 'final', هترجع: 'refund back', ترجع: 'refund back',
};

const GLOSSARY_KEYS = new Map(Object.entries(GLOSSARY).map(([key, value]) => [stemArabic(normalizeText(key)), value]));

// The English words the glossary adds for a text ('' when none)
export function glossaryTerms(text = '') {
  const added = new Set();
  for (const word of normalizeText(text).split(' ').filter(Boolean)) {
    const english = GLOSSARY_KEYS.get(word) ?? GLOSSARY_KEYS.get(stemArabic(word));
    if (english) english.split(' ').forEach((term) => added.add(term));
  }
  return [...added].join(' ');
}

// The text with the glossary's English words after it
export function withGlossary(text = '') {
  const terms = glossaryTerms(text);
  return terms ? `${text} ${terms}` : text;
}

// ---------- BM25 ----------

// docs: [{ id, title, questions: [], body }]; weights: how many times each field counts
export function buildBm25(docs, { k1 = 1.2, b = 0.75, weights = { title: 1, questions: 1, body: 1 }, tokens = normalizedTokens } = {}) {
  const prepared = docs.map((doc) => {
    const terms = [
      ...Array(weights.title).fill(tokens(doc.title)).flat(),
      ...Array(weights.questions).fill(tokens(doc.questions.join(' '))).flat(),
      ...Array(weights.body).fill(tokens(doc.body)).flat(),
    ];
    const tf = new Map();
    for (const term of terms) tf.set(term, (tf.get(term) ?? 0) + 1);
    return { id: doc.id, tf, length: terms.length };
  });
  const df = new Map();
  for (const doc of prepared) for (const term of doc.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const avgLength = prepared.reduce((sum, doc) => sum + doc.length, 0) / (prepared.length || 1);
  return { k1, b, tokens, docs: prepared, df, n: prepared.length, avgLength };
}

// Map id -> BM25 score of the query's tokens (each distinct token counted once)
export function scoreBm25(index, queryTokens) {
  const { k1, b, docs, df, n, avgLength } = index;
  const terms = [...new Set(queryTokens)];
  const scores = new Map();
  for (const doc of docs) {
    let score = 0;
    for (const term of terms) {
      const f = doc.tf.get(term);
      if (!f) continue;
      const idf = Math.log(1 + (n - df.get(term) + 0.5) / (df.get(term) + 0.5));
      score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * doc.length) / avgLength));
    }
    scores.set(doc.id, score);
  }
  return scores;
}

// ---------- Combining and choosing ----------

// Ids by score, best first (ties keep the given order)
export const rankIds = (scores) => [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

// Scores scaled to 0..1 (all 0 when they are all equal)
export function minMax(scores) {
  const values = [...scores.values()];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low;
  return new Map([...scores.entries()].map(([id, value]) => [id, span ? (value - low) / span : 0]));
}

// One score per entry from the dense (cosine) and lexical (BM25) scores, each scaled to 0..1 first:
// denseWeight × dense + (1 − denseWeight) × lexical. An entry missing from one side gets 0 there.
export function fuseScores(dense, lexical, denseWeight) {
  const d = minMax(dense);
  const l = minMax(lexical);
  const ids = new Set([...dense.keys(), ...lexical.keys()]);
  return new Map([...ids].map((id) => [id, denseWeight * (d.get(id) ?? 0) + (1 - denseWeight) * (l.get(id) ?? 0)]));
}

// ranked: [{ id, score, relevance }] best first, relevance = the entry's cosine similarity (null
// when unknown). k: at most this many; minRelevance: only entries at least this similar; margin:
// only entries within this much of the best relevance (a dynamic number: a clear best match goes
// alone, close ones go together).
export function pickEntries(ranked, { k = 3, minRelevance = null, margin = null } = {}) {
  const known = ranked.map((hit) => hit.relevance).filter((value) => typeof value === 'number');
  const best = known.length ? Math.max(...known) : null;
  return ranked
    .filter((hit) => minRelevance === null || hit.relevance >= minRelevance)
    .filter((hit) => margin === null || best === null || hit.relevance >= best - margin)
    .slice(0, k)
    .map((hit) => hit.id);
}
