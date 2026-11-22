import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.jsx';
import { formatDate } from '../../lib/format.js';

// Set by FilterChips: the filters inside it draw as chips instead of labelled selects
const ChipContext = createContext(false);
// Set by FilterBar's "All filters" panel: the filters inside it draw as panel rows (name, value)
const PanelContext = createContext(false);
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
  const panel = useContext(PanelContext);
  if (panel) {
    const chosen = options.find((option) => String(option.value) === String(value));
    return (
      <PanelRow label={label} text={value && chosen ? chosen.label : 'Any'} set={Boolean(value)}>
        <select className="filter-panel-control" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">{anyLabel === 'Any' ? `Any ${label.toLowerCase()}` : anyLabel}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </PanelRow>
    );
  }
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
  const panel = useContext(PanelContext);
  if (panel) {
    return (
      <PanelRow label={label} text={value ? formatDate(value) : 'Any'} set={Boolean(value)}>
        <input
          type="date"
          className="filter-panel-control"
          aria-label={label}
          value={value}
          min={min}
          max={max}
          onChange={(event) => onChange(event.target.value)}
          onClick={(event) => event.currentTarget.showPicker?.()}
        />
      </PanelRow>
    );
  }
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

// A filter chip whose list is drawn in the app's own style (FilterSelect's chip opens the browser's
// list instead). It looks like the other chips; the list floats above the page (a portal), so a
// panel's rounded clipping cannot cut it, and opens upward when there is no room below.
//   options: [{ value, label }]   anyLabel: the first choice, which clears the filter
// Keyboard (WAI-ARIA select-only combobox): ↓ ↑ Enter Space open; ↓ ↑ Home End move; Enter Space
// pick; Escape and Tab close. Focus stays on the chip the whole time.
export function FilterMenu({ label, value = '', onChange, options, anyLabel = `Any ${label.toLowerCase()}`, testId }) {
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (index) => `${id}-option-${index}`;
  const choices = [{ value: '', label: anyLabel }, ...options];
  const selectedIndex = Math.max(0, choices.findIndex((choice) => String(choice.value) === String(value)));
  const chosen = value ? choices[selectedIndex] : null;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selectedIndex);
  const [place, setPlace] = useState(null);
  const chipRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);

  const openList = () => {
    setActive(selectedIndex);
    setPlace(null);
    setOpen(true);
  };
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };
  const pick = (index) => {
    onChange(choices[index].value);
    close();
  };

  // Under the chip, or above it when there is no room below; kept there while the page scrolls
  useLayoutEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const chip = chipRef.current?.getBoundingClientRect();
      const list = listRef.current;
      if (!chip || !list) return;
      const height = list.offsetHeight;
      const room = window.innerHeight - chip.bottom;
      const up = room < height + 12 && chip.top > room;
      const left = Math.max(8, Math.min(chip.left, window.innerWidth - list.offsetWidth - 8));
      setPlace({ left, top: up ? chip.top - height - 6 : chip.bottom + 6, minWidth: chip.width, up });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  // A press anywhere else closes it
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (!chipRef.current?.contains(event.target) && !listRef.current?.contains(event.target)) close(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  // The highlighted option stays in view
  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const keyDown = (event) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openList();
      }
      return;
    }
    const last = choices.length - 1;
    const moves = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last };
    if (event.key in moves) {
      event.preventDefault();
      setActive(moves[event.key]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick(active);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab') {
      close(false);
    }
  };

  const text = chosen ? `${label}: ${chosen.label}` : label;
  return (
    <span ref={chipRef} className={`filter-chip filter-menu-chip${chosen ? ' is-set' : ''}${open ? ' is-open' : ''}`}>
      <span className="filter-chip-text">{text}</span>
      {!chosen && <Icon name="chevron-down" size={14} className="filter-chip-chevron" />}
      <button
        ref={buttonRef}
        type="button"
        className="filter-chip-control"
        role="combobox"
        aria-label={text}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={keyDown}
        data-testid={testId}
      />
      {chosen && (
        <button type="button" className="filter-chip-clear" onClick={() => onChange('')} aria-label={`Remove ${label} filter`}>
          <Icon name="close" size={12} strokeWidth={2.5} />
        </button>
      )}
      {open &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={label}
            className={`filter-menu${place?.up ? ' is-up' : ''}`}
            style={
              place
                ? { left: place.left, top: place.top, minWidth: place.minWidth }
                : { left: 0, top: 0, minWidth: chipRef.current?.offsetWidth, visibility: 'hidden' }
            }
            data-testid={testId && `${testId}-list`}
          >
            {choices.map((choice, index) => (
              <li
                key={choice.value || 'any'}
                id={optionId(index)}
                role="option"
                aria-selected={index === selectedIndex}
                className={`filter-menu-option${index === active ? ' is-active' : ''}`}
                data-value={choice.value}
                onPointerEnter={() => setActive(index)}
                // Keeps focus on the chip, so the click below still lands
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => pick(index)}
              >
                <span>{choice.label}</span>
                {index === selectedIndex && <Icon name="check" size={15} />}
              </li>
            ))}
          </ul>,
          document.body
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

// ---------- Filters for long lists: a few in view, the rest in an "All filters" panel ----------

// One row of the "All filters" panel: the filter's name on the left, its value on the right, the real
// control laid invisibly over the row (a click anywhere opens it)
function PanelRow({ label, text, set, children }) {
  return (
    <div className={`filter-panel-row${set ? ' is-set' : ''}`}>
      <span className="filter-panel-label">{label}</span>
      <span className="filter-panel-value">{text}</span>
      <Icon name="chevron-down" size={14} className="filter-panel-chevron" />
      {children}
    </div>
  );
}

// What a set filter reads as in the "Active filters" row: a select shows its value ("Pending"),
// a date its name and day ("Submitted from: 3 Nov 2026"). [] when the filter is not set.
function activeOf(element, index) {
  const { label, value, options, onChange } = element.props;
  if (value === undefined || value === null || value === '') return [];
  let text;
  if (element.type === FilterDate) {
    text = `${label}: ${formatDate(value)}`;
  } else {
    const chosen = options?.find((option) => String(option.value) === String(value));
    text = chosen ? chosen.label : String(value);
  }
  return [{ key: index, label, text, remove: () => onChange('') }];
}

// The filters of a list with many of them (FilterSelect / FilterDate elements, in order of use):
//   - as many as fit on one row as fixed-width boxes; only when some don't fit, the last box is
//     "All filters" (with how many are set), which holds every filter
//   - "Active filters": each set one as a pill with an x, "Clear all", and the result count
//   - "All filters" opens a side panel listing every filter as a name and its value; changes apply at
//     once, and "Show N results" closes it
// <FilterBar filters={[<FilterSelect ... />, <FilterDate ... />]} count={total} noun="students" onClearAll={...} />
export function FilterBar({ filters, count, noun = 'results', onClearAll, label = 'Filters' }) {
  // Each filter in a keyed fragment: the pages pass a plain array, without keys
  const list = [filters].flat().filter(Boolean);
  const items = list.map((element, index) => <Fragment key={index}>{element}</Fragment>);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();
  const active = list.flatMap((element, index) => activeOf(element, index));
  // noun is the plural ("students"); one result reads "1 student"
  const countText = typeof count === 'number' ? `${count} ${count === 1 ? noun.replace(/s$/, '') : noun}` : null;
  const rowRef = useRef(null);
  const measureRef = useRef(null);
  // How many filters fit on the row. A hidden copy of the row (every box, then "All filters") gives
  // each box's real width, so a long name or a set value is counted as it really is.
  const [fit, setFit] = useState(items.length);
  useLayoutEffect(() => {
    const row = rowRef.current;
    const copy = measureRef.current;
    if (!row || !copy) return undefined;
    const measure = () => {
      const boxes = [...copy.children].map((box) => box.getBoundingClientRect().width);
      const allWidth = boxes.pop();
      const gap = parseFloat(getComputedStyle(copy).columnGap) || 0;
      const room = row.clientWidth - parseFloat(getComputedStyle(row).paddingLeft) - parseFloat(getComputedStyle(row).paddingRight);
      const widthOf = (n) => boxes.slice(0, n).reduce((sum, w) => sum + w, 0) + gap * Math.max(0, n - 1);
      // Everything fits: no "All filters". Otherwise as many as fit beside the "All filters" box
      let next = boxes.length;
      if (widthOf(next) > room) {
        next = 0;
        while (next < boxes.length && widthOf(next + 1) + gap + allWidth <= room) next += 1;
      }
      setFit(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    observer.observe(copy);
    return () => observer.disconnect();
  });
  const hasPanel = fit < items.length;
  const allFilters = (props = {}) => (
    <button
      type="button"
      className={`filter-chip filter-bar-all${active.length ? ' has-active' : ''}`}
      onClick={() => setOpen(true)}
      aria-haspopup="dialog"
      aria-expanded={open}
      {...props}
    >
      <Icon name="preferences" size={15} />
      All filters
      {active.length > 0 && <span className="filter-bar-count">{active.length}</span>}
    </button>
  );

  // Open: focus the close button, Escape closes; closed again: focus back on "All filters"
  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (event) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const trigger = triggerRef.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      trigger?.focus();
    };
  }, [open]);

  return (
    <>
      <ChipContext.Provider value>
        <div ref={rowRef} className="filter-chips filter-bar" role="group" aria-label={label}>
          {items.slice(0, fit)}
          {hasPanel && allFilters({ ref: triggerRef, 'data-testid': 'all-filters' })}
        </div>
        {/* Only for measuring: never seen, never focused, never read out */}
        <div ref={measureRef} className="filter-bar filter-bar-measure" aria-hidden="true" inert>
          {items}
          {allFilters({ tabIndex: -1 })}
        </div>
      </ChipContext.Provider>

      <div className="filter-active">
        {active.length > 0 && (
          <>
            <span className="filter-active-title">Active filters</span>
            <ul className="filter-active-list">
              {active.map((item) => (
                <li key={item.key}>
                  <button type="button" className="filter-pill" onClick={item.remove} aria-label={`Remove ${item.label} filter: ${item.text}`}>
                    {item.text}
                    <Icon name="close" size={12} strokeWidth={2.5} />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" className="toolbar-clear" onClick={onClearAll}>
              Clear all
            </button>
          </>
        )}
        {countText && <span className="filter-active-count tabular">{countText}</span>}
      </div>

      {open &&
        createPortal(
          <div className="filter-panel-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setOpen(false)}>
            <aside className="filter-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
              <header className="filter-panel-head">
                <h2 id={titleId} className="filter-panel-title">
                  All filters
                </h2>
                <span className="filter-panel-options">{items.length} options</span>
                <button ref={closeRef} type="button" className="filter-panel-close" onClick={() => setOpen(false)} aria-label="Close filters">
                  <Icon name="close" size={18} />
                </button>
              </header>
              <PanelContext.Provider value>
                <div className="filter-panel-grid">{items}</div>
              </PanelContext.Provider>
              <footer className="filter-panel-foot">
                <button type="button" className="toolbar-clear" onClick={onClearAll} disabled={!active.length}>
                  Clear all
                </button>
                <button type="button" className="btn btn-primary btn-md" onClick={() => setOpen(false)} data-testid="show-results">
                  {countText ? `Show ${countText}` : 'Show results'}
                </button>
              </footer>
            </aside>
          </div>,
          document.body
        )}
    </>
  );
}
