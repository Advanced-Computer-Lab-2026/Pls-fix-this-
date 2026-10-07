// Req 7: builds a MongoDB filter that matches a student by ID, full name or GUC email.

const MAX_SEARCH_LENGTH = 100;

// Escape characters that have a special meaning in regular expressions,
// so a search like "a.b+c" is treated as plain text.
export function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSearchFilter(rawTerm) {
  // Ignore anything that is not a plain string (for example ?search[$ne]=x)
  if (typeof rawTerm !== 'string') return {};

  const term = rawTerm.trim().slice(0, MAX_SEARCH_LENGTH);
  if (!term) return {};

  const pattern = new RegExp(escapeRegex(term), 'i'); // partial match, case-insensitive

  return {
    $or: [
      { studentId: pattern },
      { fullName: pattern },
      { gucEmail: pattern },
    ],
  };
}