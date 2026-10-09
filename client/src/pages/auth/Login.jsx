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
  const [showPassword, setShowPassword] = useState(false);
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
          <div style={{ position: 'relative' }}>
            <input
              id="login-password"
              className="field-control"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="login-password"
              style={{ paddingRight: '2.5rem' }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              style={{
                position: 'absolute',
                right: '0.5rem',
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--color-accent)',
                display: 'flex',
                alignItems: 'center',
                padding: '0.25rem',
              }}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                  <line x1="3" y1="21" x2="21" y2="3"></line>
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"></path>
                  <circle cx="12" cy="12" r="3"></circle>
                </svg>
              )}
            </button>
          </div>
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
