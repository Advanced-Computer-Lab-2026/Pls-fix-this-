// Password reset in three steps on one screen: the email gets a code, the code is exchanged for a
// reset token, then the new password is set. The server never says whether an email has an account.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { Button, Field, Icon, Input, useToast } from '../../components/ui';
import { AuthLayout } from './AuthLayout.jsx';

const STEPS = {
  email: { title: 'Reset your password', subtitle: 'We’ll email you a verification code.' },
  code: { title: 'Check your email', subtitle: 'Enter the code we sent you.' },
  password: { title: 'Choose a new password', subtitle: 'You’ll sign in with it from now on.' },
};

export function ResetPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const emailError = !email.trim() ? 'Enter your GUC email' : !isGucEmail(email) ? GUC_EMAIL_MESSAGE : '';
  const passwordError = password.length < 8 ? 'Use at least 8 characters' : confirm && confirm !== password ? 'The passwords don’t match' : '';

  async function run(event, work) {
    event.preventDefault();
    setTouched(true);
    setError('');
    setBusy(true);
    try {
      await work();
      setTouched(false);
    } catch (e) {
      setError(e.status === 429 ? 'Too many attempts. Try again in a few minutes.' : e.message);
    } finally {
      setBusy(false);
    }
  }

  const alert = error && (
    <div className="auth-alert" role="alert">
      <Icon name="alert" size={18} />
      <span>{error}</span>
    </div>
  );

  return (
    <AuthLayout title={STEPS[step].title} subtitle={STEPS[step].subtitle}>
      {step === 'email' && (
        <form
          className="auth-form"
          noValidate
          onSubmit={(e) =>
            run(e, async () => {
              if (emailError) throw new Error(emailError);
              await api.post('/auth/password-reset/request', { email: email.trim().toLowerCase() });
              setStep('code');
            })
          }
        >
          {alert}
          <Field label="Email" error={touched ? emailError : ''}>
            <Input type="email" inputMode="email" autoComplete="username" placeholder="name@guc.edu.eg" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" loading={busy} className="auth-submit">
            Send code
          </Button>
          <Link to="/login" className="auth-link">
            Back to sign in
          </Link>
        </form>
      )}

      {step === 'code' && (
        <form
          className="auth-form"
          noValidate
          onSubmit={(e) =>
            run(e, async () => {
              const data = await api.post('/auth/password-reset/verify', { email: email.trim().toLowerCase(), code: code.trim() });
              setResetToken(data.resetToken);
              setStep('password');
            })
          }
        >
          {alert}
          <p className="text-callout text-secondary">If {email.trim()} has an account, a code is on its way.</p>
          <Field label="Verification code">
            <Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" loading={busy} disabled={!code.trim()} className="auth-submit">
            Verify
          </Button>
          <button type="button" className="auth-link" onClick={() => setStep('email')}>
            Use another email
          </button>
        </form>
      )}

      {step === 'password' && (
        <form
          className="auth-form"
          noValidate
          onSubmit={(e) =>
            run(e, async () => {
              if (passwordError || !confirm) throw new Error(passwordError || 'Repeat the new password');
              await api.post('/auth/password-reset/confirm', { resetToken, newPassword: password });
              toast.success('Password updated. Sign in with it now.');
              navigate('/login', { replace: true });
            })
          }
        >
          {alert}
          <Field label="New password" error={touched && password.length < 8 ? 'Use at least 8 characters' : ''}>
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </Field>
          <Field label="Repeat it" error={touched && confirm !== password ? 'The passwords don’t match' : ''}>
            <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" loading={busy} className="auth-submit">
            Set password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
