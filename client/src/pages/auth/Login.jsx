import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { Button, Field, Icon, Input } from '../../components/ui';
import { AuthLayout } from './AuthLayout.jsx';

// Sign in. Fields are checked as you go (after you first leave them), not only on submit (§16).
// After a successful sign-in, GuestRoute sends the user to their home page.
export function Login() {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const errors = {
    email: !email.trim() ? 'Enter your GUC email' : !isGucEmail(email) ? GUC_EMAIL_MESSAGE : '',
    password: !password ? 'Enter your password' : '',
  };
  const shown = (field) => (touched[field] ? errors[field] : '');

  async function onSubmit(event) {
    event.preventDefault();
    setTouched({ email: true, password: true });
    if (errors.email || errors.password) return;

    setSubmitting(true);
    setServerError('');
    try {
      await login(email.trim().toLowerCase(), password);
    } catch (err) {
      setServerError(messageFor(err));
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Sign in" subtitle="Use your GUC account to continue.">
      <form className="auth-form" onSubmit={onSubmit} noValidate>
        {serverError && (
          <div className="auth-alert" role="alert">
            <Icon name="alert" size={18} />
            <span>{serverError}</span>
          </div>
        )}

        <Field label="Email" error={shown('email')}>
          <Input
            type="email"
            autoComplete="username"
            inputMode="email"
            placeholder="name@guc.edu.eg"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            autoFocus
          />
        </Field>

        <Field label="Password" error={shown('password')}>
          <Input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, password: true }))}
          />
        </Field>

        <Button type="submit" variant="primary" loading={submitting} className="auth-submit">
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>

        <Link to="/reset-password" className="auth-link">
          Forgot your password?
        </Link>
      </form>
    </AuthLayout>
  );
}

function messageFor(err) {
  if (err?.status === 401) return 'That email and password don’t match. Check them and try again.';
  if (err?.status === 429) {
    const wait = err.retryAfter ? ` in ${Math.ceil(err.retryAfter / 60)} minute(s)` : ' in a few minutes';
    return `Too many attempts. Try again${wait}.`;
  }
  if (err?.status === 403) return err.message || 'This account has been deactivated.';
  if (!err?.status) return 'Can’t reach the server. Check your connection and try again.';
  return err.message || 'Something went wrong. Try again.';
}
