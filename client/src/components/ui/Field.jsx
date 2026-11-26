import { cloneElement, useId, useRef } from 'react';
import { Icon } from './Icon.jsx';
import './Field.css';

// A labelled form control with an optional hint and an inline error (§16: validate inline, not on
// submit). Wrap one control:
//   <Field label="Email" error={errors.email}><Input type="email" ... /></Field>
// The label, hint and error are linked to the control for screen readers.
export function Field({ label, hint, error, optional = false, children }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const control = cloneElement(children, {
    id: children.props.id ?? id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hintId, errorId].filter(Boolean).join(' ') || undefined,
  });

  return (
    <div className={`field${error ? ' field-has-error' : ''}`}>
      <label className="field-label" htmlFor={children.props.id ?? id}>
        {label}
        {optional && <span className="field-optional"> (optional)</span>}
      </label>
      {control}
      {hint && !error && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId} role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
      )}
    </div>
  );
}

export function Input(props) {
  if (props.type === 'number') return <NumberInput {...props} />;
  return <input className="input" {...props} />;
}

// A number field with its own − and + inside it, in place of the browser's small spin arrows.
// The buttons step the real input (stepUp / stepDown keep its min, max and step) and then send it an
// input event, so the page's onChange runs exactly as if the value had been typed. Typing and the
// arrow keys work as before.
function NumberInput({ ref, className = '', ...props }) {
  const inner = useRef(null);
  const setRef = (node) => {
    inner.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };
  const value = props.value === '' || props.value === undefined || props.value === null ? null : Number(props.value);
  const atMin = value !== null && props.min !== undefined && value <= Number(props.min);
  const atMax = value !== null && props.max !== undefined && value >= Number(props.max);

  function step(direction) {
    const input = inner.current;
    if (!input) return;
    if (direction > 0) input.stepUp();
    else input.stepDown();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  return (
    <span className={`number-input${props.disabled ? ' is-disabled' : ''}`}>
      {/* minus on the left, the number in the middle, plus on the right */}
      <span className="number-input-steps is-left">
        <button
          type="button"
          tabIndex={-1}
          className="number-input-step"
          onClick={() => step(-1)}
          disabled={props.disabled || props.readOnly || atMin}
          aria-label="Decrease"
        >
          <Icon name="minus" size={14} strokeWidth={2.25} />
        </button>
      </span>
      <input ref={setRef} className={`input ${className}`.trim()} {...props} />
      <span className="number-input-steps is-right">
        <button
          type="button"
          tabIndex={-1}
          className="number-input-step"
          onClick={() => step(1)}
          disabled={props.disabled || props.readOnly || atMax}
          aria-label="Increase"
        >
          <Icon name="plus" size={14} strokeWidth={2.25} />
        </button>
      </span>
    </span>
  );
}

export function Select({ children, ...props }) {
  return (
    <span className="select">
      <select className="input" {...props}>
        {children}
      </select>
      <Icon name="chevron-down" size={16} className="select-chevron" />
    </span>
  );
}

export function TextArea(props) {
  return <textarea className="input input-area" rows={4} {...props} />;
}
