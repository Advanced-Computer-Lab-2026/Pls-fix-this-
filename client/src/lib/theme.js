// The appearance (light or dark). Until someone picks one, it follows the system setting; once they
// pick, the choice is remembered on this device. index.html applies it before the first paint (so a
// dark page never flashes white); this module keeps it in step afterwards.
import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'advisely-theme';
// The browser bar's colour (meta theme-color): the page colour of each appearance
const BAR_COLORS = { light: '#f5f5f7', dark: '#111113' };

const systemQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)');

function storedChoice() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function resolve() {
  return storedChoice() ?? (systemQuery()?.matches ? 'dark' : 'light');
}

function apply(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLORS[theme]);
}

// Paper is white: anything printed (a receipt, My schedule) prints in the light appearance, and the
// screen goes back to the chosen one afterwards
if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', () => {
    document.documentElement.dataset.theme = 'light';
  });
  window.addEventListener('afterprint', () => apply(resolve()));
}

const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

function subscribe(listener) {
  listeners.add(listener);
  // Following the system: a change there (e.g. a phone switching at sunset) changes the page too
  const query = systemQuery();
  const onSystem = () => {
    if (!storedChoice()) {
      apply(resolve());
      notify();
    }
  };
  // Another tab changed the choice
  const onStorage = (event) => {
    if (event.key === STORAGE_KEY) {
      apply(resolve());
      notify();
    }
  };
  query?.addEventListener?.('change', onSystem);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener?.('change', onSystem);
    window.removeEventListener('storage', onStorage);
  };
}

const current = () => document.documentElement.dataset.theme || resolve();

export function setTheme(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage blocked (e.g. private mode): the choice lasts for this page only
  }
  const swap = () => {
    apply(theme);
    notify();
  };
  // A short cross-fade, so the whole screen does not jump from light to dark in one frame (§14)
  if (document.startViewTransition && !document.hidden) document.startViewTransition(swap);
  else swap();
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, current, () => 'light');
  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
