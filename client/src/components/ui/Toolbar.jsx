import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { formatDate } from '../../lib/format.js';

// Set by FilterChips: the filters inside it draw as chips instead of labelled selects
const ChipContext = createContext(false);
// Set by DataTable for a column header that holds a filter: the filter draws as that header
export const HeaderFilterContext = createContext(false);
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
// className / style: for a select that needs another width (e.g. the term picker's long names).
export function FilterSelect({ label, value = '', onChange, options, anyLabel = 'Any', className = '', style }) {
  const chip = useContext(ChipContext);
  const header = useContext(HeaderFilterContext);
  if (header) {
    const chosen = options.find((option) => String(option.value) === String(value));
    return (
      <span className={`header-filter${value ? ' is-set' : ''}`}>
        <span className="header-filter-text">{value && chosen ? `${label} · ${chosen.label}` : label}</span>
        <Icon name="filter" size={13} className="header-filter-icon" />
        <select className="header-filter-control" aria-label={`Filter by ${label.toLowerCase()}`} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{anyLabel === 'Any' ? `Any ${label.toLowerCase()}` : anyLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {value && (
          <button type="button" className="header-filter-clear" onClick={() => onChange('')} aria-label={`Remove ${label} filter`}>
            <Icon name="close" size={11} strokeWidth={2.5} />
          </button>
        )}
      </span>
    );
  }
  if (chip) {
    const chosen = options.find((option) => String(option.value) === String(value));
    return (
      <Chip label={label} text={value && chosen ? `${label}: ${chosen.label}` : label} set={Boolean(value)} onClear={() => onChange('')}>
        <select className="filter-chip-control" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{anyLabel === 'Any' ? `Any ${label.toLowerCase()}` : anyLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Chip>
    );
  }
  return (
    <label className={`filter-select${value ? ' is-set' : ''} ${className}`.trim()} style={style}>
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
  const chip = useContext(ChipContext);
  if (chip) {
    return (
      <Chip label={label} text={value ? `${label}: ${formatDate(value)}` : label} set={Boolean(value)} onClear={() => onChange('')}>
        <input
          type="date"
          className="filter-chip-control"
          aria-label={label}
          value={value}
          min={min}
          max={max}
          onChange={(event) => onChange(event.target.value)}
          // The whole chip opens the calendar, not only the browser's small icon
          onClick={(event) => event.currentTarget.showPicker?.()}
        />
      </Chip>
    );
  }
  return (
    <label className={`filter-select${value ? ' is-set' : ''}`}>
      <span className="filter-select-label">{label}</span>
      <input type="date" className="input" value={value} min={min} max={max} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

// The filters of a list as one row of chips under the search (FilterSelect, FilterDate and
// ClearFilters as children). An unset chip shows its name; a set one shows its value with an × to
// remove it. Each chip opens the browser's own short list, so nothing is drawn over the table.
export function FilterChips({ children, label = 'Filters' }) {
  return (
    <ChipContext.Provider value>
      <div className="filter-chips" role="group" aria-label={label}>
        {children}
      </div>
    </ChipContext.Provider>
  );
}

// One chip: the text on show, the real control laid invisibly over it (so a click opens it), and
// an × while it is set
function Chip({ label, text, set, onClear, children }) {
  return (
    <span className={`filter-chip${set ? ' is-set' : ''}`}>
      <span className="filter-chip-text">{text}</span>
      {!set && <Icon name="chevron-down" size={14} className="filter-chip-chevron" />}
      {children}
      {set && (
        <button type="button" className="filter-chip-clear" onClick={onClear} aria-label={`Remove ${label} filter`}>
          <Icon name="close" size={12} strokeWidth={2.5} />
        </button>
      )}
    </span>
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
