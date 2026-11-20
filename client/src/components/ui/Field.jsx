import { cloneElement, useId } from 'react';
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
  return <input className="input" {...props} />;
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
