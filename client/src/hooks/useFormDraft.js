// Keeps an unfinished form as a draft in this browser, so leaving the page (or reloading it) and
// coming back picks up where you were. Per user (another account on the same computer never sees
// it), saved a moment after each change, and cleared once the form is submitted or discarded.
//
//   const draft = useFormDraft('new-course');                                  // read it first
//   const [values, setValues] = useState(() => draft.initial?.values ?? EMPTY); // then restore
//   useDraftAutosave(draft, { values }, { skip: isPristine });                 // keep it saved
//   ... after a successful save: draft.clear();
//
// Browser storage may be unavailable (private window, blocked site data): the form then simply
// works without drafts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../session/SessionContext.jsx';

const PREFIX = 'advisely:draft:';

function read(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // no storage: drafts just don't survive leaving the page
  }
}

// The draft of one form (name, e.g. 'new-course') for the logged-in user
export function useFormDraft(name) {
  const { user } = useSession();
  const key = `${PREFIX}${user?.id ?? user?._id ?? 'anonymous'}:${name}`;

  // What was saved last time, read once when the page opens
  const [stored] = useState(() => read(key));
  const [savedAt, setSavedAt] = useState(stored?.savedAt ?? null);
  const stopped = useRef(false); // true after a clear, until the form is edited again

  const save = useCallback(
    (data) => {
      const at = new Date().toISOString();
      write(key, { data, savedAt: at });
      setSavedAt(at);
    },
    [key]
  );

  // Forget the draft (after a successful save, or "Discard draft")
  const clear = useCallback(() => {
    stopped.current = true;
    write(key, null);
    setSavedAt(null);
  }, [key]);

  return {
    initial: stored?.data ?? null, // the restored data, or null for a fresh form
    restoredAt: stored?.savedAt ?? null, // when the restored draft was saved
    savedAt, // when the current draft was last saved
    save,
    clear,
    stopped,
  };
}

// Saves data into the draft a moment after each change. skip: true while there is nothing worth
// keeping (e.g. the form is still empty, or it's an edit form).
export function useDraftAutosave(draft, data, { skip = false, delay = 400 } = {}) {
  const json = JSON.stringify(data);
  const last = useRef(json);
  const { save, stopped } = draft;

  // A real change after a discard or a successful save starts keeping a draft again
  useEffect(() => {
    if (json !== last.current) {
      last.current = json;
      stopped.current = false;
    }
  }, [json, stopped]);

  useEffect(() => {
    if (skip) return undefined;
    // a save still waiting when the draft is cleared is dropped, so it can't bring the draft back
    const timer = setTimeout(() => {
      if (!stopped.current) save(JSON.parse(json));
    }, delay);
    return () => clearTimeout(timer);
  }, [json, skip, delay, save, stopped]);
}

// "10:42" today, "Mon 21 Nov, 10:42" otherwise
export function draftTimeText(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  const sameDay = at.toDateString() === new Date().toDateString();
  return at.toLocaleString(
    'en-GB',
    sameDay ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
  );
}
