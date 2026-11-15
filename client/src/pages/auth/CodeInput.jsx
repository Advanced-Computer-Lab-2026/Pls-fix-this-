import { useId, useRef } from 'react';

// The emailed code as one box per digit. Typing moves to the next box, Backspace on an empty box
// goes back, the arrows move between boxes, and pasting the whole code (or the phone autofilling it
// from the email) fills every box at once. onComplete runs when the last digit is in.
//   <CodeInput value={code} onChange={setCode} onComplete={submit} inputRef={firstBoxRef} />
// invalid: outline the boxes in red without a message of their own (the page shows the server's)
export function CodeInput({ value, onChange, onComplete, length = 6, label = 'Verification code', error, invalid = false, inputRef, autoFocus, testId = 'code' }) {
  const id = useId();
  const boxes = useRef([]);
  // Each box keeps its place: an empty box is a space in the value, so clearing the middle box does
  // not shift the digits after it (and a code with a gap fails the page's 6-digit check)
  const digits = Array.from({ length }, (_, index) => (value[index] && value[index] !== ' ' ? value[index] : ''));
  const toValue = (list) => list.map((digit) => digit || ' ').join('').trimEnd();

  const focusBox = (index) => {
    const box = boxes.current[Math.max(0, Math.min(length - 1, index))];
    box?.focus();
    box?.select();
  };

  // Writes digits starting at a box (one typed, or several pasted or autofilled), then moves on
  function fill(from, typed) {
    const incoming = typed.replace(/\D/g, '');
    if (!incoming) return;
    const next = digits.slice();
    for (let i = 0; i < incoming.length && from + i < length; i += 1) next[from + i] = incoming[i];
    const joined = toValue(next);
    onChange(joined);
    const filled = Math.min(from + incoming.length, length);
    if (filled < length) focusBox(filled);
    else {
      boxes.current[length - 1]?.blur();
      if (joined.length === length && !joined.includes(' ') && onComplete) onComplete(joined);
    }
  }

  function handleKeyDown(event, index) {
    if (event.key === 'Backspace') {
      event.preventDefault();
      const next = digits.slice();
      if (next[index]) {
        next[index] = '';
        onChange(toValue(next));
      } else if (index > 0) {
        next[index - 1] = '';
        onChange(toValue(next));
        focusBox(index - 1);
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusBox(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusBox(index + 1);
    }
  }

  return (
    <div className={`code-input ${error || invalid ? 'has-error' : ''}`}>
      <span className="field-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="code-input-boxes" role="group" aria-labelledby={`${id}-label`} aria-describedby={error ? `${id}-error` : undefined} data-testid={testId}>
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(element) => {
              boxes.current[index] = element;
              if (index === 0 && inputRef) inputRef.current = element;
            }}
            className={`code-input-box ${digit ? 'is-filled' : ''}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            // Only the first box takes the autofilled code; the rest are filled from it
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={error || invalid ? true : undefined}
            value={digit}
            autoFocus={autoFocus && index === 0}
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              const typed = event.target.value;
              // Typing into a box that already holds a digit gives the old one plus the new: keep the new
              const fresh = digit && typed.length === 2 ? (typed[0] === digit ? typed[1] : typed[0]) : typed;
              fill(index, fresh);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            onPaste={(event) => {
              event.preventDefault();
              fill(index, event.clipboardData.getData('text'));
            }}
            data-testid={`${testId}-${index}`}
          />
        ))}
      </div>
      {error && (
        <p id={`${id}-error`} className="field-error" data-testid={`${testId}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
