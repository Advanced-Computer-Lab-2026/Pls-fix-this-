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
  const items = [children].flat(Infinity).filter(Boolean);
  const clear = items.find((el) => el.type === ClearFilters);
  const filters = items.filter((el) => el.type !== ClearFilters);
  return (
    <FilterRow
      filters={filters}
      label={label}
      onReset={clear?.props.onClear}
      resetVisible={clear ? Boolean(clear.props.visible) : undefined}
      collapsible
    />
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

// ---------- The filter row: every list's filters look and work the same ----------
// A row of buttons, one per filter ("Advisor ⌄"). Opening one shows its choices underneath as pills
// ("All", then each option); the chosen pill is filled. A set button reads "Advisor: Dr. Hana" in the
// accent. Reset, at the end of the row, clears them all. Only one filter is open at a time; Escape
// closes it. A date filter shows a date field instead of pills.
//   filters: FilterSelect / FilterMenu / FilterDate elements (their props are read: label, value,
//            onChange, options, anyLabel, min, max)
//   onReset: clears every filter (left out: each filter's onChange('') is called)
//   count + noun: "12 students" beside Reset
//   collapsible: the row is hidden behind a "Filters" button that sits beside the search field
//                (the toolbar's next item); the button shows how many filters are set
export function FilterRow({ filters, onReset, resetVisible, count, noun = 'results', label = 'Filters', collapsible = false }) {
  const list = groupDateRanges([filters].flat().filter((el) => el && el.props && el.props.label));
  const [open, setOpen] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const setOf = (el) =>
    el.type === DATE_RANGE
      ? el.props.range.some(setOf)
      : el.props.value !== undefined && el.props.value !== null && el.props.value !== '';
  const anySet = list.some(setOf);
  const showReset = resetVisible ?? anySet;
  const countText = typeof count === 'number' ? `${count} ${count === 1 ? noun.replace(/s$/, '') : noun}` : null;
  const current = open !== null ? list[open] : null;

  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (event) => event.key === 'Escape' && setOpen(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!list.length) {
    return showReset && onReset ? (
      <div className="frow">
        <div className="frow-buttons">
          <span className="frow-end">
            <button type="button" className="frow-reset" onClick={onReset}>
              Reset
            </button>
          </span>
        </div>
      </div>
    ) : null;
  }

  const reset = () => {
    setOpen(null);
    if (onReset) onReset();
    else list.flatMap((el) => (el.type === DATE_RANGE ? el.props.range : [el])).forEach((el) => setOf(el) && el.props.onChange(''));
  };

  const textOf = (el) => {
    const { label: name, value, options } = el.props;
    if (!setOf(el)) return name;
    if (el.type === DATE_RANGE) {
      const [from, to] = el.props.range.map((d) => d.props.value);
      if (from && to) return `${name}: ${formatDate(from)} – ${formatDate(to)}`;
      return from ? `${name}: from ${formatDate(from)}` : `${name}: until ${formatDate(to)}`;
    }
    if (el.type === FilterDate) return `${name}: ${formatDate(value)}`;
    const chosen = options?.find((option) => String(option.value) === String(value));
    return `${name}: ${chosen ? chosen.label : value}`;
  };

  const row = (
    <div className="frow" id={panelId}>
      <div className="frow-buttons" role="group" aria-label={label}>
        {list.map((el, index) => {
          const isOpen = open === index;
          return (
            <button
              key={el.props.label}
              type="button"
              className={`frow-btn${isOpen ? ' is-open' : ''}${setOf(el) ? ' is-set' : ''}`}
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : index)}
            >
              {textOf(el)}
              <Icon name="chevron-down" size={15} className="frow-chevron" />
            </button>
          );
        })}
        <span className="frow-end">
          {countText && <span className="frow-count tabular">{countText}</span>}
          <button type="button" className="frow-reset" onClick={reset} disabled={!showReset}>
            Reset
          </button>
        </span>
      </div>
      {current && <FilterChoices el={current} />}
    </div>
  );
  if (!collapsible) return row;

  // Beside the search: the Filters button (with the number set); the row opens on its own line
  const setCount = list.filter(setOf).length;
  return (
    <>
      <button
        type="button"
        className={`filter-toggle${expanded ? ' is-open' : ''}${setCount ? ' is-set' : ''}`}
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => {
          setExpanded(!expanded);
          setOpen(null);
        }}
        data-testid="filter-toggle"
      >
        <Icon name="filter" size={16} />
        Filters
        {setCount > 0 && <span className="filter-toggle-count tabular">{setCount}</span>}
      </button>
      {expanded && row}
    </>
  );
}

// The open filter's choices: pills ("All" first; clicking the chosen pill again clears the filter),
// or a small date field (Reset clears it)
function FilterChoices({ el }) {
  const { label, value = '', onChange, options = [], anyLabel, min, max } = el.props;
  if (el.type === DATE_RANGE) return <DateRangeChoices label={label} range={el.props.range} />;
  if (el.type === FilterDate) {
    return (
      <div className="frow-pills" role="group" aria-label={label}>
        <input
          type="date"
          className="input frow-date"
          aria-label={label}
          value={value}
          min={min}
          max={max}
          onChange={(event) => onChange(event.target.value)}
          onClick={(event) => event.currentTarget.showPicker?.()}
        />
      </div>
    );
  }
  const all = !anyLabel || anyLabel === 'Any' || /^Any /.test(anyLabel) ? 'All' : anyLabel;
  const choices = [{ value: '', label: all }, ...options];
  return (
    <div className="frow-pills" role="group" aria-label={label}>
      {choices.map((choice) => {
        const on = String(choice.value) === String(value ?? '');
        return (
          <button
            key={choice.value || 'all'}
            type="button"
            className={`frow-pill${on ? ' is-on' : ''}`}
            aria-pressed={on}
            // Clicking the chosen pill again removes the filter (back to "All")
            onClick={() => onChange(on ? '' : choice.value)}
          >
            {choice.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Date ranges: "Submitted from" + "Submitted to" are one "Submitted" filter ----------
// A FilterDate labelled "<X> from" directly followed by one labelled "<X> to" becomes a single entry
// (plain "From" + "To" becomes "Date"). Opening it shows two buttons, Start and End, each opening
// the date picker. The pages keep passing two FilterDates; only the row draws them as one.
const DATE_RANGE = Symbol('date range');
const FROM_LABEL = /^(.*?)\s*from$/i;
const TO_LABEL = /^(.*?)\s*to$/i;

function groupDateRanges(list) {
  const grouped = [];
  for (let i = 0; i < list.length; i += 1) {
    const el = list[i];
    const next = list[i + 1];
    const from = el.type === FilterDate && FROM_LABEL.exec(el.props.label);
    const to = next?.type === FilterDate && TO_LABEL.exec(next.props.label);
    if (from && to && from[1].toLowerCase() === to[1].toLowerCase()) {
      // A stand-in element: FilterRow reads its type and props, it is never rendered
      grouped.push({ type: DATE_RANGE, key: el.props.label, props: { label: from[1] || 'Date', range: [el, next] } });
      i += 1;
    } else {
      grouped.push(el);
    }
  }
  return grouped;
}

// One date as a button ("Start: 1 Nov 2026"); a date field laid over it opens the picker.
// Its own × clears just that end.
function DateEndButton({ name, el }) {
  const { label, value = '', onChange, min, max } = el.props;
  return (
    <span className={`frow-dateend${value ? ' is-set' : ''}`}>
      <span className="frow-dateend-text">
        {name}: {value ? formatDate(value) : 'Any'}
      </span>
      <Icon name="terms" size={15} className="frow-dateend-icon" />
      <input
        type="date"
        className="frow-dateend-input"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => event.currentTarget.showPicker?.()}
      />
      {value && (
        <button type="button" className="frow-dateend-clear" onClick={() => onChange('')} aria-label={`Clear ${label}`}>
          <Icon name="close" size={12} strokeWidth={2.5} />
        </button>
      )}
    </span>
  );
}

function DateRangeChoices({ label, range: [from, to] }) {
  return (
    <div className="frow-pills" role="group" aria-label={label}>
      <DateEndButton name="Start" el={from} />
      <DateEndButton name="End" el={to} />
    </div>
  );
}

// The filters of a list (kept for the pages that use it): the filter row with a result count
// <FilterBar filters={[<FilterSelect ... />, <FilterDate ... />]} count={total} noun="students" onClearAll={...} />
export function FilterBar({ filters, count, noun = 'results', onClearAll, label = 'Filters' }) {
  return <FilterRow filters={filters} count={count} noun={noun} onReset={onClearAll} label={label} collapsible />;
}
