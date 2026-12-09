// Ranking pieces for the benchmark's experiments. The ones production uses (normalisation, the
// glossary, BM25, fusion, choosing the entries) live in src/modules/chatbot/knowledge/ranking.js and
// are re-exported here, so the benchmark measures the very code the assistant runs. What stays here
// was tested and not adopted: the basic tokenizer, reciprocal rank fusion and MMR
// (docs/CHATBOT_RETRIEVAL_EVAL.md).
export {
  GLOSSARY,
  buildBm25,
  fuseScores,
  glossaryTerms,
  minMax,
  normalizeText,
  normalizedTokens,
  pickEntries,
  rankIds,
  scoreBm25,
  stemArabic,
  withGlossary,
  withPreviousMessage,
} from '../../src/modules/chatbot/knowledge/ranking.js';

// The basic tokens: lower case, split on anything that isn't a letter or a digit
export const basicTokens = (text = '') =>
  String(text)
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

// Reciprocal rank fusion: each list is ids best first; an id missing from a list gets nothing from it
export function rrf(lists, { k = 60, weights = lists.map(() => 1) } = {}) {
  const scores = new Map();
  lists.forEach((list, index) => {
    list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + weights[index] / (k + rank + 1)));
  });
  return scores;
}

// Maximal marginal relevance: picks k ids from the pool, trading relevance (0..1) against
// similarity to what is already picked. similarity(a, b) -> 0..1
export function mmr(pool, similarity, { k = 3, lambda = 0.7 } = {}) {
  const picked = [];
  const left = [...pool];
  while (picked.length < k && left.length) {
    let bestIndex = 0;
    let bestValue = -Infinity;
    left.forEach((hit, index) => {
      const overlap = picked.length ? Math.max(...picked.map((other) => similarity(hit.id, other.id))) : 0;
      const value = lambda * hit.score - (1 - lambda) * overlap;
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    });
    picked.push(left.splice(bestIndex, 1)[0]);
  }
  return picked.map((hit) => hit.id);
}
