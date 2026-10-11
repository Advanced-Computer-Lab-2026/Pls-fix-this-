// Req 1: log in with a GUC email. There is no sign-up: accounts are created by the university.
// After login, GuestRoute sends the user to their role's home page.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, Field } from '../../components/ui';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { AuthLayout } from './AuthLayout.jsx';

export function Login() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (!isGucEmail(email)) {
      setEmailError(GUC_EMAIL_MESSAGE);
      return;
    }
    setEmailError('');
    if (!password) {
      setError('Enter your password');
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
    <AuthLayout title="Log in" subtitle="Scheduling and advising for GUC students and staff." testId="login-page">
      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <Field
          label="GUC email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          hint={emailError ? undefined : 'Ends in @guc.edu.eg or @student.guc.edu.eg'}
          error={emailError}
          testId="login-email"
        />
        <div className="field">
          <div className="auth-label-row">
            <label htmlFor="login-password" className="field-label">
              Password
            </label>
            <Link to="/reset-password" className="auth-forgot" data-testid="login-forgot">
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            className="field-control"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            data-testid="login-password"
          />
        </div>
        {error && (
          <p role="alert" className="auth-alert" data-testid="login-error">
            {error}
          </p>
        )}
        <Button type="submit" loading={busy} testId="login-submit">
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
