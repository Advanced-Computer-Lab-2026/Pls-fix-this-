// Req 2: reset a forgotten password in three steps on one page: email → 6-digit code → new password.
// The API answers the same whether or not the email has an account, and so does this page.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner, Button, Input, Link, useKumoToastManager } from '@cloudflare/kumo';
import { ArrowLeft, CheckCircle, Circle, Info, WarningCircle } from '@phosphor-icons/react';
import { api } from '../../lib/api.js';
import { GUC_EMAIL_MESSAGE, OTP_CODE, checkPassword, isGucEmail } from '../../lib/authRules.js';
import { PasswordInput } from '../../components/auth/PasswordInput.jsx';
import { AuthLayout } from './AuthLayout.jsx';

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

function stepClass(index, currentIndex) {
  if (index === currentIndex) return 'border-kumo-brand font-medium text-kumo-default';
  if (index < currentIndex) return 'border-kumo-brand/40';
  return 'border-kumo-line';
}

function StepIndicator({ current }) {
  const currentIndex = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="flex gap-2 text-xs text-kumo-subtle" aria-label="Steps">
      {STEPS.map((step, index) => (
        <li
          key={step.id}
          aria-current={index === currentIndex ? 'step' : undefined}
          className={`flex-1 border-t-[3px] pt-2 ${stepClass(index, currentIndex)}`}
        >
          {index + 1}. {step.label}
        </li>
      ))}
    </ol>
  );
}

export function ResetPassword() {
  const navigate = useNavigate();
  const toasts = useKumoToastManager();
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
  const emailRef = useRef(null);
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
      emailRef.current?.focus();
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

  async function handleCodeSubmit(event) {
    event.preventDefault();
    resetMessages();
    if (!OTP_CODE.test(code.trim())) {
      setFieldError('Enter the 6-digit code from the email');
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const data = await api.post('/auth/password-reset/verify', { email: email.trim(), code: code.trim() });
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
      toasts.add({ title: message, variant: 'success' });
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
      {info && <Banner icon={<Info weight="fill" />} description={info} role="status" data-testid="reset-message" />}
      {error && (
        <Banner
          variant="error"
          icon={<WarningCircle weight="fill" />}
          description={error}
          role="alert"
          data-testid="reset-error"
        />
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
        <Link href="/login" variant="plain" className="group flex items-center gap-2" data-testid="reset-back-to-login">
          <ArrowLeft
            aria-hidden="true"
            className="transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none"
          />
          Back to log in
        </Link>
      }
      testId="reset-page"
    >
      <StepIndicator current={step} />

      {step === 'email' && (
        <form className="flex flex-col gap-4" onSubmit={handleEmailSubmit} noValidate>
          {alerts}
          <Input
            ref={emailRef}
            label="GUC email"
            type="email"
            autoComplete="username"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            description="Ends in @guc.edu.eg or @student.guc.edu.eg"
            error={fieldError}
            aria-invalid={fieldError ? true : undefined}
            disabled={busy}
            data-testid="reset-email"
            autoFocus
          />
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={secondsLeft > 0}
            aria-busy={busy || undefined}
            className="w-full justify-center"
            data-testid="reset-request"
          >
            {secondsLeft > 0 ? `Send code (wait ${secondsLeft} s)` : 'Send code'}
          </Button>
        </form>
      )}

      {step === 'code' && (
        <form className="flex flex-col gap-4" onSubmit={handleCodeSubmit} noValidate>
          {alerts}
          <Input
            ref={codeRef}
            label="Verification code"
            size="lg"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            className="text-lg tracking-[0.3em] tabular-nums"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            error={fieldError}
            aria-invalid={fieldError ? true : undefined}
            disabled={busy}
            data-testid="reset-code"
            autoFocus
          />
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            aria-busy={busy || undefined}
            className="w-full justify-center"
            data-testid="reset-verify"
          >
            Continue
          </Button>
          <div className="flex flex-wrap justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResend}
              loading={resending}
              disabled={secondsLeft > 0}
              data-testid="reset-resend"
            >
              {secondsLeft > 0 ? `Resend code in ${secondsLeft} s` : 'Resend code'}
            </Button>
            <Button variant="ghost" size="sm" onClick={startOver} data-testid="reset-change-email">
              Use a different email
            </Button>
          </div>
        </form>
      )}

      {step === 'password' && (
        <form className="flex flex-col gap-4" onSubmit={handlePasswordSubmit} noValidate>
          {alerts}
          <PasswordInput
            label="New password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            data-testid="reset-password"
            aria-describedby="reset-rules"
            autoFocus
          />
          <ul id="reset-rules" className="flex flex-col gap-1 text-sm" aria-label="Password rules" data-testid="reset-rules">
            {rules.map((rule) => (
              <li
                key={rule.id}
                className={`flex items-center gap-2 ${rule.met ? 'text-kumo-success' : 'text-kumo-subtle'}`}
                data-testid={`reset-rule-${rule.id}`}
                data-met={rule.met}
              >
                {rule.met ? <CheckCircle weight="fill" size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                {rule.label}
                <span className="sr-only">{rule.met ? ' (done)' : ' (missing)'}</span>
              </li>
            ))}
          </ul>
          <PasswordInput
            label="Confirm new password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            error={confirm && !matches ? 'The passwords do not match' : ''}
            disabled={busy}
            data-testid="reset-confirm-password"
          />
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!allRulesMet || !matches}
            aria-busy={busy || undefined}
            className="w-full justify-center"
            data-testid="reset-submit"
          >
            Set new password
          </Button>
          {error && (
            <Button variant="ghost" size="sm" onClick={startOver} data-testid="reset-start-over">
              Request a new code
            </Button>
          )}
        </form>
      )}
    </AuthLayout>
  );
}
