import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createSpring,
  prefersReducedMotion,
  project,
  rubberband,
  SPRINGS,
  trackHorizontalDrag,
} from '../../lib/motion.js';
import { Icon } from './Icon.jsx';
import './Toast.css';

// Short messages that confirm what just happened (§16: completion, error).
//   const toast = useToast();
//   toast.success('Term created');  toast.error('Could not save');  toast.info('...', { action })
// action: { label, onClick } for e.g. "Undo".
const ToastContext = createContext(null);
const ICONS = { success: 'check', error: 'alert', info: 'info' };
let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback(({ message, tone = 'info', action, duration = 5000 }) => {
    const id = nextId++;
    // At most three at once: older ones make way
    setToasts((list) => [...list.slice(-2), { id, message, tone, action, duration }]);
    return id;
  }, []);

  const value = useMemo(
    () => ({
      show,
      success: (message, options) => show({ ...options, message, tone: 'success' }),
      // Errors stay longer: they usually need reading
      error: (message, options) => show({ duration: 8000, ...options, message, tone: 'error' }),
      info: (message, options) => show({ ...options, message, tone: 'info' }),
    }),
    [show]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onRemove={remove} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

function ToastItem({ toast, onRemove }) {
  const ref = useRef(null);
  const spring = useRef(null);
  const leaving = useRef(false);
  const [fading, setFading] = useState(false);

  // Leaves to the right, the way it came in (§7). With a swipe it carries the finger's speed.
  const dismiss = useCallback(
    (velocity = 0) => {
      const el = ref.current;
      if (!el || leaving.current) return;
      leaving.current = true;
      if (prefersReducedMotion()) {
        // Reduced motion: a fade instead of travel
        setFading(true);
        setTimeout(() => onRemove(toast.id), 180);
        return;
      }
      spring.current.to(el.offsetWidth + 32, { ...SPRINGS.default, velocity }, () => onRemove(toast.id));
    },
    [onRemove, toast.id]
  );

  // Arrives from the right, then can be grabbed and swiped away at any moment
  useLayoutEffect(() => {
    const el = ref.current;
    const width = () => el.offsetWidth;
    const x = createSpring(width() + 32, (value) => {
      el.style.transform = `translate3d(${value}px, 0, 0)`;
      // Fades as it travels off, so a half-swiped toast reads as "going"
      el.style.opacity = String(Math.max(0, 1 - Math.max(0, value) / (width() * 1.2)));
    });
    spring.current = x;
    x.to(0, SPRINGS.default);

    let start = 0;
    const cleanup = trackHorizontalDrag(el, {
      enabled: () => !leaving.current,
      // Grabbed mid-flight: carry on from where it is on screen right now (§3)
      onStart() {
        x.stop();
        start = x.value;
      },
      onMove(dx) {
        const next = start + dx;
        // Right: follows 1:1. Left: there's nothing that way, so it resists (§9)
        x.set(next >= 0 ? next : -rubberband(-next, width()));
      },
      onEnd(dx, velocity) {
        const next = start + dx;
        // Decide by where the flick would land, not where the finger let go (§6)
        if (next + project(velocity) > width() * 0.5) dismiss(velocity);
        else x.to(0, { ...SPRINGS.sheet, velocity });
      },
    });
    return () => {
      cleanup();
      x.stop();
    };
  }, [dismiss]);

  // Auto-dismiss, paused while it's hovered, focused or held
  useEffect(() => {
    const el = ref.current;
    if (!toast.duration || !el) return undefined;
    let remaining = toast.duration;
    let started = Date.now();
    let timer = setTimeout(() => dismiss(), remaining);
    const pause = () => {
      clearTimeout(timer);
      remaining -= Date.now() - started;
    };
    const resume = () => {
      clearTimeout(timer);
      started = Date.now();
      timer = setTimeout(() => dismiss(), Math.max(remaining, 1500));
    };
    el.addEventListener('pointerenter', pause);
    el.addEventListener('pointerleave', resume);
    el.addEventListener('focusin', pause);
    el.addEventListener('focusout', resume);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('pointerenter', pause);
      el.removeEventListener('pointerleave', resume);
      el.removeEventListener('focusin', pause);
      el.removeEventListener('focusout', resume);
    };
  }, [toast.duration, dismiss]);

  return (
    <div
      ref={ref}
      className={`toast toast-${toast.tone}${fading ? ' toast-fading' : ''}`}
      role={toast.tone === 'error' ? 'alert' : 'status'}
    >
      <Icon name={ICONS[toast.tone]} size={18} className="toast-icon" />
      <p className="toast-message">{toast.message}</p>
      {toast.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            toast.action.onClick();
            dismiss();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="toast-close" onClick={() => dismiss()} aria-label="Dismiss">
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
