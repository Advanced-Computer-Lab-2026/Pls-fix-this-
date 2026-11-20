// A dropdown drawn in the app's own style, for the card form's expiry month and year. A native
// <select> opens a list the operating system draws, which CSS cannot theme, so this is a
// "select-only combobox" (WAI-ARIA APG): a button that opens a listbox, with the keyboard of a
// native select. Focus stays on the button the whole time, so the card's highlight and the form's
// blur validation behave exactly as they did with a <select>.
//
//   options: [{ value, label, hint?, disabled? }]   value: the chosen option's value, or ''
//   onChange(value), onFocus, onBlur: like an input's
//   autoComplete: kept on a hidden native <select>, so the browser can still autofill the card
//
// Keyboard: ↓ ↑ Enter Space open it; ↓ ↑ Home End PageUp PageDown move; Enter Space pick;
// Escape and Tab close it; typing jumps to the first option that starts with what was typed.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../ui';

const TYPEAHEAD_MS = 700;
const PAGE = 5;

export function CardSelect({
  id,
  ref,
  value,
  options,
  onChange,
  onFocus,
  onBlur,
  placeholder = 'Select',
  disabled = false,
  autoComplete,
  'aria-invalid': ariaInvalid,
  'aria-describedby': describedBy,
  'data-testid': testId,
}) {
  const ownId = useId();
  const buttonId = id ?? ownId;
  const listId = `${buttonId}-list`;
  const optionId = (index) => `${buttonId}-option-${index}`;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [placement, setPlacement] = useState('below');
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const typed = useRef({ text: '', at: 0 });

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = options[selectedIndex];
  const enabled = (index) => index >= 0 && index < options.length && !options[index].disabled;

  // The nearest option that can be picked, starting at `from` and stepping by `step`
  const nearestEnabled = (from, step) => {
    for (let index = from; index >= 0 && index < options.length; index += step) {
      if (enabled(index)) return index;
    }
    return -1;
  };

  const setButton = (node) => {
    buttonRef.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  const openList = () => {
    if (disabled) return;
    setActive(enabled(selectedIndex) ? selectedIndex : nearestEnabled(0, 1));
    setOpen(true);
  };

  const pick = (index) => {
    if (!enabled(index)) return;
    if (options[index].value !== value) onChange(options[index].value);
    setOpen(false);
  };

  // Opens below the button, or above it when there is not enough room below
  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !listRef.current) return;
    const button = buttonRef.current.getBoundingClientRect();
    const height = listRef.current.offsetHeight;
    const below = window.innerHeight - button.bottom;
    setPlacement(below < height + 12 && button.top > below ? 'above' : 'below');
  }, [open]);

  // The option the keyboard is on stays in view
  useEffect(() => {
    if (!open || active < 0) return;
    const list = listRef.current;
    const option = list?.children[active];
    if (!option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }, [open, active]);

  // A press anywhere else closes it
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  // Typing "0", "8" goes to "08"; typing "2", "0", "2", "9" goes to "2029"
  const typeAhead = (key) => {
    const now = Date.now();
    const text = now - typed.current.at > TYPEAHEAD_MS ? key : typed.current.text + key;
    typed.current = { text, at: now };
    const lower = text.toLowerCase();
    const match = options.findIndex(
      (option, index) =>
        enabled(index) &&
        (String(option.label).toLowerCase().startsWith(lower) || option.hint?.toLowerCase().startsWith(lower))
    );
    if (match < 0) return;
    // Closed, it changes the value straight away, as a native select does
    if (open) setActive(match);
    else if (options[match].value !== value) onChange(options[match].value);
  };

  const onKeyDown = (event) => {
    const { key } = event;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) {
        event.preventDefault();
        openList();
      } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        typeAhead(key);
      }
      return;
    }

    const move = (to) => {
      event.preventDefault();
      if (to >= 0) setActive(to);
    };
    if (key === 'ArrowDown') move(nearestEnabled(active + 1, 1));
    else if (key === 'ArrowUp') move(nearestEnabled(active - 1, -1));
    else if (key === 'Home') move(nearestEnabled(0, 1));
    else if (key === 'End') move(nearestEnabled(options.length - 1, -1));
    else if (key === 'PageDown') move(nearestEnabled(Math.min(active + PAGE, options.length - 1), -1));
    else if (key === 'PageUp') move(nearestEnabled(Math.max(active - PAGE, 0), 1));
    else if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      pick(active);
    } else if (key === 'Escape') {
      // Only the list closes, not the payment sheet around it
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (key === 'Tab') {
      setOpen(false);
    } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      typeAhead(key);
    }
  };

  return (
    <span className={`pc-select${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        id={buttonId}
        ref={setButton}
        className={`input pc-select-button${selected ? '' : ' is-placeholder'}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-invalid={ariaInvalid}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={(event) => {
          setOpen(false);
          onBlur?.(event);
        }}
        data-testid={testId}
        data-value={value}
      >
        <span className="pc-select-value">{selected ? selected.label : placeholder}</span>
        <Icon name="chevron-down" size={16} className="pc-select-chevron" />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-labelledby={buttonId}
          tabIndex={-1}
          className={`pc-select-list is-${placement}`}
          data-testid={testId && `${testId}-list`}
          // Clicking an option must not take focus off the button
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={option.value === value}
              aria-disabled={option.disabled || undefined}
              className={`pc-select-option${index === active ? ' is-active' : ''}`}
              onPointerMove={() => enabled(index) && index !== active && setActive(index)}
              onClick={() => pick(index)}
              data-value={option.value}
            >
              <span className="pc-select-option-label">{option.label}</span>
              {option.hint && <span className="pc-select-option-hint">{option.hint}</span>}
              {option.value === value && <Icon name="check" size={15} className="pc-select-option-check" />}
            </li>
          ))}
        </ul>
      )}

      {/* For the browser's card autofill only: hidden from people and screen readers, and kept in
          step with the value both ways */}
      {autoComplete && (
        <select
          className="pc-select-native"
          tabIndex={-1}
          aria-hidden="true"
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        >
          <option value="" />
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}
