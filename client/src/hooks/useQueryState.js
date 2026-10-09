import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

// List state (search, filters, page) kept in the URL query string, so a list survives reloads,
// can be shared as a link, and Back returns to the same results.
//
//   const [query, setQuery, clearQuery] = useQueryState({ page: '1' });
//   setQuery({ search: 'ahmed' });   // empty values are removed; page resets to 1
//   setQuery({ page: 3 });           // page changes keep the other params
//   clearQuery(['major', 'search']); // removes those keys (and the page)
export function useQueryState(defaults = {}) {
  const [params, setParams] = useSearchParams();
  const defaultsKey = JSON.stringify(defaults);

  const query = useMemo(
    () => ({ ...JSON.parse(defaultsKey), ...Object.fromEntries(params) }),
    [params, defaultsKey]
  );

  // Changes start from the URL as it is now, not as it was at the last render: a debounced search
  // can fire after a filter changed, and must not undo that filter.
  const update = useCallback(
    (edit) => {
      const next = new URLSearchParams(window.location.search);
      edit(next);
      setParams(next);
    },
    [setParams]
  );

  const setQuery = useCallback(
    (changes) =>
      update((next) => {
        for (const [key, value] of Object.entries(changes)) {
          if (value === undefined || value === null || value === '') next.delete(key);
          else next.set(key, String(value));
        }
        // Any change other than the page itself starts the results again from page 1
        if (!('page' in changes)) next.delete('page');
      }),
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
