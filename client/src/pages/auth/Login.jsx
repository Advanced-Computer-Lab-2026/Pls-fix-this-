// Req 1: log in with a GUC email. There is no sign-up: accounts are created by the university.
// After login, GuestRoute sends the user to their role's home page.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Icon } from '../../components/ui';
import { AuthField } from './AuthField.jsx';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { AuthLayout } from './AuthLayout.jsx';

export function Login() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setPasswordError('');

    // A mistake is shown under its field, and the cursor is put back there
    if (!isGucEmail(email)) {
      setEmailError(GUC_EMAIL_MESSAGE);
      emailRef.current?.focus();
      return;
    }
    setEmailError('');
    if (!password) {
      setPasswordError('Enter your password');
      passwordRef.current?.focus();
      return;
    }

    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      // The server's own wording: wrong credentials (401) or a deactivated account (403)
      setError(err.message);
      setBusy(false);
    }
  }

  // Caps Lock is a common reason a right password is refused; say so while typing
  const watchCapsLock = (event) => setCapsLock(Boolean(event.getModifierState?.('CapsLock')));

  return (
    <AuthLayout
      title="Log in"
      subtitle="Use your GUC email and password."
      footer={
        <Link to="/reset-password" className="auth-foot-link" data-testid="login-forgot">
          Forgot your password?
        </Link>
      }
      testId="login-page"
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <p role="alert" className="auth-alert" data-testid="login-error">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </p>
        )}
        <AuthField
          ref={emailRef}
          label="GUC email"
          type="email"
          autoComplete="username"
          inputMode="email"
          placeholder="name@student.guc.edu.eg"
          spellCheck={false}
          autoCapitalize="none"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            // Once corrected, the complaint goes at once rather than on the next submit
            if (emailError && isGucEmail(e.target.value)) setEmailError('');
          }}
          // Checked as soon as the field is left, not only on submit
          onBlur={() => email.trim() && !isGucEmail(email) && setEmailError(GUC_EMAIL_MESSAGE)}
          error={emailError}
          disabled={busy}
          testId="login-email"
        />
        <AuthField
          ref={passwordRef}
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            if (passwordError) setPasswordError('');
          }}
          onKeyDown={watchCapsLock}
          onKeyUp={watchCapsLock}
          onBlur={() => setCapsLock(false)}
          hint={capsLock && !passwordError ? 'Caps Lock is on' : undefined}
          error={passwordError}
          disabled={busy}
          testId="login-password"
        />
        <Button variant="primary" type="submit" loading={busy} data-testid="login-submit">
          {busy ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
    </AuthLayout>
  );
}
