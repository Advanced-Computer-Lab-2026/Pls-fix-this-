import { useLayoutEffect, useRef } from 'react';
import { createSpring, SPRINGS } from '../../lib/motion.js';
import './Tabs.css';

// Sections of one screen (e.g. a student's Overview / Schedule / Transcript).
//   tabs: [{ id, label, count? }], value: the current id, onChange(id)
// The current tab is marked by an indicator that slides between tabs on two springs (position and
// width), so a quick second click redirects it from where it is (§3). Arrow keys move between tabs.
export function Tabs({ tabs, value, onChange, label = 'Sections' }) {
  const listRef = useRef(null);
  const barRef = useRef(null);
  const springs = useRef(null);
  const placed = useRef(false);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const state = { x: 0, w: 0 };
    const draw = () => {
      bar.style.transform = `translate3d(${state.x}px, 0, 0) scaleX(${state.w / 100})`;
    };
    springs.current = {
      x: createSpring(0, (v) => ((state.x = v), draw())),
      w: createSpring(0, (v) => ((state.w = v), draw())),
    };
    return () => {
      springs.current.x.stop();
      springs.current.w.stop();
    };
  }, []);

  useLayoutEffect(() => {
    const active = listRef.current?.querySelector('[aria-selected="true"]');
    if (!active) return;
    const { x, w } = springs.current;
    if (!placed.current) {
      x.set(active.offsetLeft);
      w.set(active.offsetWidth);
      placed.current = true;
    } else {
      x.to(active.offsetLeft, SPRINGS.default);
      w.to(active.offsetWidth, SPRINGS.default);
    }
  }, [value, tabs.length]);

  // A resize changes where the tabs are; follow without animating
  useLayoutEffect(() => {
    const list = listRef.current;
    const observer = new ResizeObserver(() => {
      const active = list.querySelector('[aria-selected="true"]');
      if (active && springs.current) {
        springs.current.x.set(active.offsetLeft);
        springs.current.w.set(active.offsetWidth);
      }
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  function onKeyDown(event) {
    const index = tabs.findIndex((tab) => tab.id === value);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = tabs[(index + step + tabs.length) % tabs.length];
    onChange(next.id);
    listRef.current.querySelector(`[data-tab="${next.id}"]`)?.focus();
  }

  return (
    <div className="tabs" role="tablist" aria-label={label} ref={listRef} onKeyDown={onKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-tab={tab.id}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="tab"
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
            {tab.count != null && <span className="tab-count tabular">{tab.count}</span>}
          </button>
        );
      })}
      <span ref={barRef} className="tabs-indicator" aria-hidden="true" />
    </div>
  );
}
