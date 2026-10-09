import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import './SearchBar.css';

// A search box that reports its value once the user stops typing for debounceMs
export function SearchBar({ value = '', onChange, placeholder = 'Search', label, debounceMs = 300, testId }) {
  const [text, setText] = useState(value);
  const timer = useRef(null);
  // The debounced call uses the latest onChange, not the one from the keystroke's render
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Follow outside changes (for example "Clear all" or the Back button)
  useEffect(() => {
    setText(value);
  }, [value]);

  useEffect(() => () => clearTimeout(timer.current), []);

  function handleChange(event) {
    const next = event.target.value;
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChangeRef.current(next.trim()), debounceMs);
  }

  function clear() {
    clearTimeout(timer.current);
    setText('');
    onChange('');
  }

  return (
    <div className="search">
      <Icon name="search" size={18} className="search-icon" />
      <input
        type="search"
        className="search-input"
        value={text}
        onChange={handleChange}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        data-testid={testId}
      />
      {text && (
        <button
          type="button"
          className="search-clear"
          onClick={clear}
          aria-label="Clear search"
          data-testid={testId ? `${testId}-clear` : undefined}
        >
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}
