import { useState } from 'react';
import { InputGroup } from '@cloudflare/kumo';
import { Eye, EyeSlash } from '@phosphor-icons/react';

// A labelled Kumo password field with a show/hide toggle. Extra props (value, onChange,
// autoComplete, data-testid, ...) go to the <input>; `ref` reaches the <input> too.
export function PasswordInput({ label, error, disabled, ref, ...rest }) {
  const [visible, setVisible] = useState(false);

  return (
    <InputGroup label={label} error={error ? { message: error, match: true } : undefined} disabled={disabled}>
      {/* The group's <label> already names the input; aria-label repeats it only because Kumo's
          inner Input checks its own props and warns otherwise */}
      <InputGroup.Input
        ref={ref}
        type={visible ? 'text' : 'password'}
        aria-label={typeof label === 'string' ? label : undefined}
        aria-invalid={error ? true : undefined}
        {...rest}
      />
      {/* Kumo needs ghost buttons inside an Addon, or the group's label overlay covers them */}
      <InputGroup.Addon align="end">
        <InputGroup.Button
          variant="ghost"
          shape="square"
          icon={visible ? EyeSlash : Eye}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          onClick={() => setVisible(!visible)}
        />
      </InputGroup.Addon>
    </InputGroup>
  );
}
