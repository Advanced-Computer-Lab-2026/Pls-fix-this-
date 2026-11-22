import { useRef } from 'react';
import './Tabs.css';

// Sections of one screen (e.g. a student's Overview / Schedule / Transcript).
//   tabs: [{ id, label, count? }], value: the current id, onChange(id)
// Switching works the way Lina's design does: each tab carries its own underline, so the open tab
// is marked at once, in the same accent as the menu bar's "you are here" mark, with nothing
// sliding between tabs. Arrow keys move between tabs.
// variant 'segmented': the quick-filter look (a grey track, the chosen one raised in white)
export function Tabs({ tabs, value, onChange, label = 'Sections', variant }) {
  const listRef = useRef(null);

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
    <div className={`tabs${variant === 'segmented' ? ' tabs-segmented' : ''}`} role="tablist" aria-label={label} ref={listRef} onKeyDown={onKeyDown}>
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
    </div>
  );
}
