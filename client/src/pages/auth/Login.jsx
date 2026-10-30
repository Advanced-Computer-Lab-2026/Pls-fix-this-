// Req 1: log in with a GUC email. There is no sign-up: accounts are created by the university.
// After login, GuestRoute sends the user to their role's home page.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Field, Icon } from '../../components/ui';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { AuthLayout } from './AuthLayout.jsx';

export function Login() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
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

  return (
    <AuthLayout
      title="Log in"
      subtitle="Scheduling and advising for GUC students and staff."
      meta={<span className="auth-badge">GUC accounts</span>}
      footer={
        <Link to="/reset-password" className="auth-foot-link" data-testid="login-forgot">
          Forgot password?
          <Icon name="chevronRight" size={16} />
        </Link>
      }
      testId="login-page"
    >
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <p role="alert" className="auth-alert" data-testid="login-error">
            {error}
          </p>
        )}
        <Field
          ref={emailRef}
          label="GUC email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          hint={emailError ? undefined : 'Ends in @guc.edu.eg or @student.guc.edu.eg'}
          error={emailError}
          disabled={busy}
          testId="login-email"
        />
        <Field
          ref={passwordRef}
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={passwordError}
          disabled={busy}
          testId="login-password"
        />
        <Button type="submit" loading={busy} testId="login-submit">
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
