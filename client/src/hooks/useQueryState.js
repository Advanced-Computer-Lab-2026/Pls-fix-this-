import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

// List state (search, filters, tab, page) kept in the URL query string, so a list survives reloads,
// can be shared as a link, and Back returns to the same results (§16 wayfinding).
//
//   const [query, setQuery, clearQuery] = useQueryState();
//   setQuery({ search: 'ahmed' });   // empty values are removed; the page goes back to 1
//   setQuery({ page: 3 });           // a page change keeps everything else
//   clearQuery(['major', 'search']); // removes those keys (and the page)
export function useQueryState(defaults = {}) {
  const [params, setParams] = useSearchParams();
  const defaultsKey = JSON.stringify(defaults);

  const query = useMemo(
    () => ({ ...JSON.parse(defaultsKey), ...Object.fromEntries(params) }),
    [params, defaultsKey]
  );

  // Each change starts from the URL as it is now, so a search that lands after a filter changed
  // can't undo that filter
  const update = useCallback(
    (edit, options) => {
      const next = new URLSearchParams(window.location.search);
      edit(next);
      setParams(next, options);
    },
    [setParams]
  );

  const setQuery = useCallback(
    (changes, options) =>
      update((next) => {
        for (const [key, value] of Object.entries(changes)) {
          if (value === undefined || value === null || value === '') next.delete(key);
          else next.set(key, String(value));
        }
        if (!('page' in changes)) next.delete('page');
      }, options),
    [update]
  );

  const clearQuery = useCallback(
    (keys) =>
      update((next) => {
        for (const key of keys) next.delete(key);
        next.delete('page');
      }),
    [update]
  );

  return [query, setQuery, clearQuery];
}
