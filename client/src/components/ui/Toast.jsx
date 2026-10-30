import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { createSpring, project, rubberband, trackHorizontalDrag } from '../../lib/motion.js';
import './Toast.css';

const ToastContext = createContext(null);
const DURATION_MS = 5000;
// Long enough to notice a mistake and reach the button; WCAG asks for a way to extend it,
// so hovering or focusing the toast pauses the countdown
const UNDO_MS = 8000;
// Matches .toast.is-leaving in Toast.css: how long a toast takes to leave before it is removed
const EXIT_MS = 200;
const ICONS = { success: 'check', error: 'alert', info: 'info', undo: 'undo' };

// Short confirmations in the corner: toast.success('Advisor added'), toast.error(err.message)
//
// Two kinds of undo:
// - toast.success(message, { action: { label: 'Undo', onClick } }) for an action that already
//   happened and has an inverse (deactivate → activate).
// - toast.undoable({ message, commit, onUndo, onDone, onError }) for a delete the server cannot
//   take back. Nothing is sent yet: commit() runs when the countdown ends, unless Undo is pressed.
//   The timer lives here, above the routes, so leaving the page does not cancel or lose it.
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);
  // id → { timer, remaining, startedAt, run } for every toast with a countdown
  const timers = useRef(new Map());
  // id → the pending commit of an undoable action
  const pending = useRef(new Map());

  const remove = useCallback((id) => {
    const entry = timers.current.get(id);
    if (entry) clearTimeout(entry.timer);
    timers.current.delete(id);
    // Leave first (a short fade and slide, see Toast.css), then drop it from the list
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), EXIT_MS);
  }, []);

  const startTimer = useCallback((id, ms, run) => {
    const timer = setTimeout(run, ms);
    timers.current.set(id, { timer, remaining: ms, startedAt: Date.now(), run });
  }, []);

  const pause = useCallback((id) => {
    const entry = timers.current.get(id);
    if (!entry || entry.paused) return;
    clearTimeout(entry.timer);
    timers.current.set(id, { ...entry, paused: true, remaining: entry.remaining - (Date.now() - entry.startedAt) });
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, paused: true } : t)));
  }, []);

  const resume = useCallback((id) => {
    const entry = timers.current.get(id);
    if (!entry?.paused) return;
    startTimer(id, Math.max(entry.remaining, 1500), entry.run);
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, paused: false } : t)));
  }, [startTimer]);

  const show = useCallback(
    (tone, message, { action } = {}) => {
      const id = nextId.current++;
      setToasts((list) => [...list, { id, tone, message, action, duration: DURATION_MS }]);
      startTimer(id, action ? UNDO_MS : DURATION_MS, () => remove(id));
      return id;
    },
    [remove, startTimer]
  );

  const runCommit = useCallback(
    async (id) => {
      const job = pending.current.get(id);
      if (!job) return;
      pending.current.delete(id);
      remove(id);
      try {
        const result = await job.commit();
        job.onDone?.(result);
      } catch (err) {
        job.onError?.(err);
        show('error', err.message);
      }
    },
    [remove, show]
  );

  const undoable = useCallback(
    ({ message, commit, onUndo, onDone, onError, undoneMessage = 'Undone. Nothing was changed.' }) => {
      const id = nextId.current++;
      pending.current.set(id, { commit, onUndo, onDone, onError, undoneMessage });
      setToasts((list) => [...list, { id, tone: 'undo', message, duration: UNDO_MS, undoable: true }]);
      startTimer(id, UNDO_MS, () => runCommit(id));
      return id;
    },
    [runCommit, startTimer]
  );

  const undo = useCallback(
    (id) => {
      const job = pending.current.get(id);
      if (!job) return;
      pending.current.delete(id);
      remove(id);
      job.onUndo?.();
      show('info', job.undoneMessage);
    },
    [remove, show]
  );

  // Sends every waiting delete now, e.g. before logging out
  const flush = useCallback(() => Promise.all([...pending.current.keys()].map((id) => runCommit(id))), [runCommit]);

  // Closing the tab would drop a waiting delete: ask the browser to confirm first
  useEffect(() => {
    const onBeforeUnload = (event) => {
      if (pending.current.size === 0) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const api = useMemo(
    () => ({
      success: (message, options) => show('success', message, options),
      error: (message, options) => show('error', message, options),
      info: (message, options) => show('info', message, options),
      undoable,
      flush,
    }),
    [show, undoable, flush]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <SwipeAway
            key={toast.id}
            // Swiping away a pending delete means "go ahead now", like its close button
            onDismiss={() => (toast.undoable ? runCommit(toast.id) : remove(toast.id))}
            onGrab={() => pause(toast.id)}
            onRelease={() => resume(toast.id)}
            className={`toast toast-${toast.tone} ${toast.paused ? 'is-paused' : ''} ${toast.leaving ? 'is-leaving' : ''}`}
            role="status"
            data-testid="toast"
            data-tone={toast.tone}
            style={{ '--toast-duration': `${toast.undoable || toast.action ? UNDO_MS : toast.duration}ms` }}
            onMouseEnter={() => pause(toast.id)}
            onMouseLeave={() => resume(toast.id)}
            onFocus={() => pause(toast.id)}
            onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && resume(toast.id)}
          >
            <Icon name={ICONS[toast.tone]} size={18} className="toast-icon" />
            <p className="toast-message">{toast.message}</p>
            {toast.undoable && (
              <button type="button" className="toast-action" onClick={() => undo(toast.id)} data-testid="toast-undo">
                Undo
              </button>
            )}
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  remove(toast.id);
                  toast.action.onClick();
                }}
                data-testid="toast-action"
              >
                {toast.action.label}
              </button>
            )}
            {toast.undoable ? (
              // Dismissing a pending delete means "go ahead now", not "forget it"
              <button type="button" className="toast-close" onClick={() => runCommit(toast.id)} aria-label="Dismiss and apply now">
                <Icon name="close" size={16} />
              </button>
            ) : (
              <button type="button" className="toast-close" onClick={() => remove(toast.id)} aria-label="Dismiss">
                <Icon name="close" size={16} />
              </button>
            )}
            <span className="toast-progress" aria-hidden="true" />
          </SwipeAway>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// A toast can be thrown off to the right. It follows the finger (or mouse) 1:1, resists being
// pulled the other way, and a flick toward the edge is enough: the projected resting point, not
// where it was let go, decides. It leaves the way it was thrown, at the speed it was thrown.
function SwipeAway({ onDismiss, onGrab, onRelease, children, ...props }) {
  const ref = useRef(null);
  const handlers = useRef({ onDismiss, onGrab, onRelease });
  handlers.current = { onDismiss, onGrab, onRelease };

  useEffect(() => {
    const element = ref.current;
    const spring = createSpring(0, (x) => {
      element.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
      element.style.opacity = x > 0 ? String(Math.max(0, 1 - x / element.offsetWidth)) : '';
    });
    let grabbedAt = 0;
    let gone = false;
    const stop = trackHorizontalDrag(element, {
      enabled: () => !gone,
      onStart: () => {
        grabbedAt = spring.value;
        spring.stop();
        // The CSS enter/leave transition would make the toast lag behind the finger
        element.style.transition = 'none';
        handlers.current.onGrab?.();
      },
      onMove: (dx) => {
        const x = grabbedAt + dx;
        spring.set(x < 0 ? rubberband(x, element.offsetWidth) : x);
      },
      onEnd: (_dx, velocity) => {
        const width = element.offsetWidth;
        if (spring.value + project(velocity) > width / 2) {
          gone = true;
          spring.to(width + 32, { damping: 1, response: 0.25, velocity: Math.max(velocity, 0) });
          handlers.current.onDismiss();
          return;
        }
        spring.to(0, { damping: 0.8, response: 0.3, velocity }, () => {
          element.style.transition = '';
        });
        handlers.current.onRelease?.();
      },
    });
    return () => {
      spring.stop();
      stop();
    };
  }, []);

  return (
    <div ref={ref} {...props}>
      {children}
    </div>
  );
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}
