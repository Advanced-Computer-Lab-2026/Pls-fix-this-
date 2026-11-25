import { useCallback, useEffect, useRef, useState } from 'react';

// Loads data for a screen and keeps only the newest answer: a slow reply to an older search can
// never replace a newer one.
//
//   const { data, loading, error, reload, setData } = useLoad(() => api.get('/courses', query), [queryKey]);
//
// load: returns a promise (or null to skip, e.g. while a term isn't chosen yet).
// While reloading, the previous data stays on screen, so nothing jumps.
export function useLoad(load, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const latest = useRef(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  // The deps the last load started with. When they've just changed (e.g. a term was put in the URL),
  // this render comes before the effect that starts the new load: it must already say "loading",
  // or the page shows the old answer (often "nothing here") for one frame before the load begins.
  const ranWith = useRef(null);
  const stale =
    !ranWith.current || ranWith.current.length !== deps.length || deps.some((dep, i) => !Object.is(dep, ranWith.current[i]));

  const run = useCallback(() => {
    const id = ++latest.current;
    ranWith.current = deps;
    const promise = loadRef.current();
    if (!promise) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true, error: null }));
    promise
      .then((data) => id === latest.current && setState({ data, loading: false, error: null }))
      .catch((error) => id === latest.current && setState((s) => ({ ...s, loading: false, error })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    run();
    return () => {
      latest.current += 1;
    };
  }, [run]);

  const setData = useCallback((update) => {
    setState((s) => ({ ...s, data: typeof update === 'function' ? update(s.data) : update }));
  }, []);

  return { ...state, loading: state.loading || stale, reload: run, setData };
}

// The rows of one page of a list that is fully loaded, and what Pagination needs.
// A page past the end (a filter made the list shorter) shows the last page.
export function usePaged(rows = [], page, pageSize = 15) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  return {
    pageRows: rows.slice((current - 1) * pageSize, current * pageSize),
    page: current,
    totalPages,
    total,
    pageSize,
  };
}
