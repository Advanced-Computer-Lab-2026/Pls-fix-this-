// Req 2: reset a forgotten password in three steps on one page: email → 6-digit code → new password.
// The API answers the same whether or not the email has an account, and so does this page.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import {Button, useToast } from '../../components/ui';
import { AuthField } from './AuthField.jsx';
import { GUC_EMAIL_MESSAGE, OTP_CODE, checkPassword, isGucEmail } from '../../lib/authRules.js';
import { AuthLayout } from './AuthLayout.jsx';
import { CodeInput } from './CodeInput.jsx';

// The API allows one code per email per minute
const RESEND_COOLDOWN_SECONDS = 60;

const STEPS = [
  { id: 'email', label: 'Email' },
  { id: 'code', label: 'Code' },
  { id: 'password', label: 'New password' },
];

// A 429 says how long to wait in Retry-After; put the number into the message
function errorMessage(err) {
  if (err.status === 429 && err.retryAfter) {
    return `${err.message}. Try again in ${err.retryAfter} seconds.`;
  }
  return err.message;
}

// Seconds left until `until` (a timestamp), counting down once a second
function useCountdown(until) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

function StepIndicator({ current }) {
  const currentIndex = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="auth-steps" aria-label="Steps">
      {STEPS.map((step, index) => (
        <li
          key={step.id}
          aria-current={index === currentIndex ? 'step' : undefined}
          className={index < currentIndex ? 'is-done' : undefined}
        >
          {index + 1}. {step.label}
        </li>
      ))}
    </ol>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(null);
  const secondsLeft = useCountdown(cooldownUntil);
  const codeRef = useRef(null);

  const rules = checkPassword(password);
  const allRulesMet = rules.every((r) => r.met);
  const matches = password === confirm;

  function startCooldown(seconds) {
    setCooldownUntil(Date.now() + seconds * 1000);
  }

  function resetMessages() {
    setError('');
    setFieldError('');
    setInfo('');
  }

  async function requestCode() {
    const { message } = await api.post('/auth/password-reset/request', { email: email.trim() });
    setInfo(message);
    startCooldown(RESEND_COOLDOWN_SECONDS);
  }

  async function handleEmailSubmit(event) {
    event.preventDefault();
    resetMessages();
    if (!isGucEmail(email)) {
      setFieldError(GUC_EMAIL_MESSAGE);
      return;
    }
    setBusy(true);
    try {
      await requestCode();
      setStep('code');
    } catch (err) {
      setError(errorMessage(err));
      if (err.status === 429 && err.retryAfter) startCooldown(err.retryAfter);
    } finally {
      setBusy(false);
    }
  }

  async function handleResend() {
    resetMessages();
    setResending(true);
    try {
      await requestCode();
      setCode('');
      codeRef.current?.focus();
    } catch (err) {
      setError(errorMessage(err));
      if (err.status === 429 && err.retryAfter) startCooldown(err.retryAfter);
    } finally {
      setResending(false);
    }
  }

  // From the Continue button, or straight from the boxes when the last digit is typed (entered then
  // holds the full code, since the state update has not arrived yet)
  async function handleCodeSubmit(event, entered = code) {
    event?.preventDefault();
    if (busy) return;
    resetMessages();
    if (!OTP_CODE.test(entered.trim())) {
      setFieldError('Enter the 6-digit code from the email');
      return;
    }
    setBusy(true);
    try {
      const data = await api.post('/auth/password-reset/verify', { email: email.trim(), code: entered.trim() });
      setResetToken(data.resetToken);
      setStep('password');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    resetMessages();
    if (!allRulesMet || !matches) return;
    setBusy(true);
    try {
      const { message } = await api.post('/auth/password-reset/confirm', { resetToken, newPassword: password });
      toast.success(message);
      navigate('/login', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  function startOver() {
    resetMessages();
    setCode('');
    setResetToken('');
    setPassword('');
    setConfirm('');
    // The cooldown is per email; a repeat of the same email gets the API's own wait message
    setCooldownUntil(null);
    setStep('email');
  }

  const alerts = (
    <>
      {info && (
        <p role="status" className="auth-alert auth-alert-info" data-testid="reset-message">
          {info}
        </p>
      )}
      {error && (
        <p role="alert" className="auth-alert" data-testid="reset-error">
          {error}
        </p>
      )}
    </>
  );

  return (
    <AuthLayout
      title="Reset your password"
      subtitle={
        step === 'email'
          ? 'We will email you a 6-digit code.'
          : step === 'code'
            ? `Enter the code sent to ${email.trim()}.`
            : 'Choose a new password.'
      }
      footer={
        <Link to="/login" className="auth-foot-link" data-testid="reset-back-to-login">
          Back to log in
        </Link>
      }
      testId="reset-page"
    >
      <StepIndicator current={step} />

      {step === 'email' && (
        <form className="auth-form" onSubmit={handleEmailSubmit} noValidate>
          <AuthField
            label="GUC email"
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@guc.edu.eg or name@student.guc.edu.eg"
            error={fieldError}
            testId="reset-email"
            autoFocus
          />
          {alerts}
          <Button variant="primary" type="submit" loading={busy} disabled={secondsLeft > 0} data-testid="reset-request">
            {secondsLeft > 0 ? `Send code (wait ${secondsLeft} s)` : 'Send code'}
          </Button>
        </form>
      )}

      {step === 'code' && (
        <form className="auth-form" onSubmit={handleCodeSubmit} noValidate>
          <CodeInput
            inputRef={codeRef}
            value={code}
            onChange={(next) => {
              setCode(next);
              // Correcting the code clears what was wrong with it
              if (fieldError) setFieldError('');
              if (error) setError('');
            }}
            onComplete={(full) => handleCodeSubmit(null, full)}
            error={fieldError}
            invalid={Boolean(error)}
            testId="reset-code"
            autoFocus
          />
          {alerts}
          <Button variant="primary" type="submit" loading={busy} data-testid="reset-verify">
            Continue
          </Button>
          <div className="auth-links">
            <button
              type="button"
              className="auth-link-button"
              onClick={handleResend}
              disabled={secondsLeft > 0 || resending}
              data-testid="reset-resend"
            >
              {secondsLeft > 0 ? `Resend code in ${secondsLeft} s` : 'Resend code'}
            </button>
            <button type="button" className="auth-link-button" onClick={startOver} data-testid="reset-change-email">
              Use a different email
            </button>
          </div>
        </form>
      )}

      {step === 'password' && (
        <form className="auth-form" onSubmit={handlePasswordSubmit} noValidate>
          <AuthField
            label="New password"
            type="password"
            autoComplete="new-password"
            placeholder="Choose a new password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            testId="reset-password"
            aria-describedby="reset-rules"
            autoFocus
          />
          <ul id="reset-rules" className="password-rules" aria-label="Password rules" data-testid="reset-rules">
            {rules.map((rule) => (
              <li
                key={rule.id}
                className={`password-rule ${rule.met ? 'is-met' : ''}`}
                data-testid={`reset-rule-${rule.id}`}
                data-met={rule.met}
              >
                {rule.label}
                <span className="visually-hidden">{rule.met ? ' (done)' : ' (missing)'}</span>
              </li>
            ))}
          </ul>
          <AuthField
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            placeholder="Type the new password again"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={confirm && !matches ? 'The passwords do not match' : ''}
            testId="reset-confirm-password"
          />
          {alerts}
          <Button variant="primary" type="submit" loading={busy} disabled={!allRulesMet || !matches} data-testid="reset-submit">
            Set new password
          </Button>
          {error && (
            <button type="button" className="auth-link-button" onClick={startOver} data-testid="reset-start-over">
              Request a new code
            </button>
          )}
        </form>
      )}

    </AuthLayout>
  );
}
