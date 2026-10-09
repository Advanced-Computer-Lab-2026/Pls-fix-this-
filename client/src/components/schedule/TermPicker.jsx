// The academic term a page works on. Fed by GET /api/academic-terms and kept in the URL
// (?termId=), so a page survives a reload and can be shared as a link. Used by Offerings,
// Publish, Templates, Assign and the student schedule pages; they read the choice from the URL:
//   const [query] = useQueryState();   // query.termId
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Field } from '../ui';

const PHASE_LABELS = {
  registration: 'registration open',
  ongoing: 'ongoing',
  upcoming: 'upcoming',
  ended: 'ended',
};

// The term a page opens on: the one in registration, else the ongoing one, else the next upcoming
// one, else whatever exists. Pure: terms in, term (or null) out.
export function defaultTerm(terms) {
  const startsFirst = (a, b) => new Date(a.startDate) - new Date(b.startDate);
  return (
    terms.find((term) => term.phase === 'registration') ??
    terms.find((term) => term.phase === 'ongoing') ??
    terms.filter((term) => term.phase === 'upcoming').sort(startsFirst)[0] ??
    terms[0] ??
    null
  );
}

// onLoaded(terms) is called once with every term shown, for pages that show more than the name.
// filter(term) keeps only the terms a page works on (e.g. no upcoming ones); all by default.
export function TermPicker({ label = 'Term', testId = 'term-picker', onLoaded, filter }) {
  const [query, setQuery] = useQueryState();
  const [, setParams] = useSearchParams();
  const [terms, setTerms] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/academic-terms')
      .then(({ terms: all }) => {
        if (cancelled) return;
        const loaded = filter ? all.filter(filter) : all;
        setTerms(loaded);
        onLoaded?.(loaded);
      })
      .catch((err) => !cancelled && setError(err));
    return () => {
      cancelled = true;
    };
    // Loaded once per page; onLoaded and filter are callbacks, not dependencies
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // No term in the URL (or one that no longer exists): fall back to the default. Replaces the
  // history entry, so Back leaves the page instead of bouncing to the default again.
  const known = terms?.some((term) => term._id === query.termId);
  useEffect(() => {
    if (!terms || known) return;
    const fallback = defaultTerm(terms);
    if (!fallback) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('termId', fallback._id);
        return next;
      },
      { replace: true }
    );
  }, [terms, known, setParams]);

  if (error) {
    return (
      <p className="notice notice-danger" data-testid={`${testId}-error`}>
        {error.message}
      </p>
    );
  }
  if (terms && terms.length === 0) {
    return (
      <p className="notice" data-testid={`${testId}-empty`}>
        No academic terms yet. An administrator creates them under Terms.
      </p>
    );
  }

  const options = terms
    ? terms.map((term) => ({ value: term._id, label: `${term.name} (${PHASE_LABELS[term.phase] ?? term.phase})` }))
    : [{ value: '', label: 'Loading terms…' }];

  return (
    <Field
      as="select"
      label={label}
      options={options}
      value={known ? query.termId : ''}
      disabled={!terms}
      onChange={(event) => setQuery({ termId: event.target.value })}
      testId={testId}
    />
  );
}
