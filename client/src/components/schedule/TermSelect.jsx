// The academic term a page works on, kept in the URL (?termId=) so a reload or a shared link opens
// the same term. With no term in the URL it picks the sensible one: registration, else ongoing,
// else the next upcoming one. Pages read the choice with useQueryState().termId.
import { useEffect } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { FilterSelect } from '../ui';

const PHASES = { registration: 'registration', ongoing: 'ongoing', upcoming: 'upcoming', ended: 'ended' };

export function defaultTerm(terms) {
  const byStart = (a, b) => new Date(a.startDate) - new Date(b.startDate);
  return (
    terms.find((t) => t.phase === 'registration') ??
    terms.find((t) => t.phase === 'ongoing') ??
    terms.filter((t) => t.phase === 'upcoming').sort(byStart)[0] ??
    terms[0] ??
    null
  );
}

// Loads the terms once; onTerms(terms) lets a page show more than the name
export function useTerms() {
  return useLoad(() => api.get('/academic-terms').then((d) => d.terms ?? []), []);
}

export function TermSelect({ terms, label = 'Term' }) {
  const [query, setQuery] = useQueryState();
  const known = terms?.some((t) => t._id === query.termId);

  // No (or an unknown) term in the URL: choose the default without adding a history entry
  useEffect(() => {
    if (!terms || known) return;
    const fallback = defaultTerm(terms);
    if (fallback) setQuery({ termId: fallback._id }, { replace: true });
  }, [terms, known, setQuery]);

  const options = (terms ?? []).map((t) => ({ value: t._id, label: `${t.name}${PHASES[t.phase] ? ` · ${PHASES[t.phase]}` : ''}` }));
  // Wide enough for the longest name ("Summer Round 2 2026/2027 · registration") plus the arrow,
  // so the chosen term is never cut off
  const longest = Math.max('Choose a term'.length, ...options.map((o) => o.label.length));

  return (
    <FilterSelect
      label={label}
      value={known ? query.termId : ''}
      anyLabel={terms ? 'Choose a term' : 'Loading…'}
      onChange={(termId) => setQuery({ termId })}
      options={options}
      className="filter-select-term"
      style={{ minWidth: `min(100%, calc(${longest}ch + 3rem))` }}
    />
  );
}
