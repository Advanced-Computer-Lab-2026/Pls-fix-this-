import { useId } from 'react';
import './Field.css';

// A labelled input or select with an optional hint and error. Extra props go to the control.
export function Field({ label, hint, error, as = 'input', options, testId, className = '', ...rest }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const controlProps = {
    id,
    className: 'field-control',
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'data-testid': testId,
    ...rest,
  };

  return (
    <div className={`field ${error ? 'field-has-error' : ''} ${className}`.trim()}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      {as === 'select' ? (
        <select {...controlProps}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input {...controlProps} />
      )}
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error" data-testid={testId ? `${testId}-error` : undefined}>
          {error}
        </p>
      )}
    </div>
  );
}
