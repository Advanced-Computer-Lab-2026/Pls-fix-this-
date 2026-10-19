// Req 1: log in with a GUC email. There is no sign-up: accounts are created by the university.
// After login, GuestRoute sends the user to their role's home page.
import { useRef, useState } from 'react';
import { Badge, Banner, Button, Input, Link } from '@cloudflare/kumo';
import { ArrowRight, WarningCircle } from '@phosphor-icons/react';
import { useSession } from '../../session/SessionContext.jsx';
import { GUC_EMAIL_MESSAGE, isGucEmail } from '../../lib/authRules.js';
import { PasswordInput } from '../../components/auth/PasswordInput.jsx';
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
      meta={
        <Badge variant="outline" icon={<span className="size-1.5 rounded-full bg-kumo-brand" />}>
          GUC accounts
        </Badge>
      }
      footer={
        <Link
          href="/reset-password"
          variant="plain"
          className="group flex w-full items-center justify-between"
          data-testid="login-forgot"
        >
          Forgot password?
          <ArrowRight
            aria-hidden="true"
            className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
          />
        </Link>
      }
      testId="login-page"
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {error && (
          <Banner
            variant="error"
            icon={<WarningCircle weight="fill" />}
            description={error}
            role="alert"
            data-testid="login-error"
          />
        )}
        <Input
          ref={emailRef}
          label="GUC email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          description="Ends in @guc.edu.eg or @student.guc.edu.eg"
          error={emailError}
          aria-invalid={emailError ? true : undefined}
          disabled={busy}
          data-testid="login-email"
        />
        <PasswordInput
          ref={passwordRef}
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={passwordError}
          disabled={busy}
          data-testid="login-password"
        />
        <Button
          type="submit"
          variant="primary"
          loading={busy}
          aria-busy={busy || undefined}
          className="w-full justify-center"
          data-testid="login-submit"
        >
          Log in
        </Button>
      </form>
    </AuthLayout>
  );
}
