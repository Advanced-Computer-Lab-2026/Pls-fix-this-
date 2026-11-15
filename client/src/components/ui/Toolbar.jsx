import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import './Toolbar.css';

// The row above a list: a search field and filters side by side (§16 grouping: they all narrow the
// same list, so they sit together, right above it).
export function Toolbar({ children, className = '' }) {
  return <div className={`toolbar ${className}`}>{children}</div>;
}

// A search box. Each keystroke shows at once; the search itself runs once typing pauses, so the
// list isn't reloaded on every letter. The clear button empties it at once.
export function SearchField({ value = '', onChange, placeholder = 'Search', label, delay = 250 }) {
  const [text, setText] = useState(value);
  const timer = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Follow outside changes (Clear all, Back)
  useEffect(() => setText(value), [value]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function handle(event) {
    const next = event.target.value;
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChangeRef.current(next.trim()), delay);
  }

  function clear() {
    clearTimeout(timer.current);
    setText('');
    onChange('');
  }

  return (
    <div className="search-field">
      <Icon name="search" size={17} className="search-field-icon" />
      <input
        type="search"
        className="input search-field-input"
        value={text}
        onChange={handle}
        onKeyDown={(event) => event.key === 'Escape' && text && clear()}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
      />
      {text && (
        <button type="button" className="search-field-clear" onClick={clear} aria-label="Clear search">
          <Icon name="close" size={14} strokeWidth={2.25} />
        </button>
      )}
    </div>
  );
}

// A compact labelled select for a toolbar. options: [{ value, label }]. An empty value means "any".
export function FilterSelect({ label, value = '', onChange, options, anyLabel = 'Any' }) {
  return (
    <label className={`filter-select${value ? ' is-set' : ''}`}>
      <span className="filter-select-label">{label}</span>
      <span className="select">
        <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{anyLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" size={15} className="select-chevron" />
      </span>
    </label>
  );
}

// A compact date input for a toolbar (e.g. "Submitted from")
export function FilterDate({ label, value = '', onChange, min, max }) {
  return (
    <label className={`filter-select${value ? ' is-set' : ''}`}>
      <span className="filter-select-label">{label}</span>
      <input type="date" className="input" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

// "Clear filters": shown only while something narrows the list
export function ClearFilters({ visible, onClear, children = 'Clear filters' }) {
  if (!visible) return null;
  return (
    <button type="button" className="toolbar-clear" onClick={onClear}>
      {children}
    </button>
  );
}

// "Showing 1–15 of 43" with previous / next. Hidden when everything fits on one page.
export function Pagination({ page, totalPages, total, pageSize, onPage, noun = 'results' }) {
  if (!total || totalPages <= 1) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  return (
    <nav className="pagination" aria-label="Pages">
      <p className="text-footnote text-secondary tabular">
        {first}–{last} of {total} {noun}
      </p>
      <div className="pagination-buttons">
        <button type="button" className="pagination-button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <Icon name="chevron-left" size={16} />
        </button>
        <span className="text-footnote tabular" aria-current="page">
          Page {page} of {totalPages}
        </span>
        <button type="button" className="pagination-button" onClick={() => onPage(page + 1)} disabled={page >= totalPages} aria-label="Next page">
          <Icon name="chevron-right" size={16} />
        </button>
      </div>
    </nav>
  );
}
