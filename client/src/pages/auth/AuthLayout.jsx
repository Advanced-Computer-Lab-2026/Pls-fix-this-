import './auth.css';

// The frame for the pages a guest sees (login, reset password): brand above one centred card
export function AuthLayout({ title, subtitle, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <div className="auth-inner">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            A
          </span>
          <span className="auth-brand-name">Advisely</span>
        </div>
        <section className="auth-card">
          <header className="auth-header">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </header>
          {children}
        </section>
      </div>
    </main>
  );
}
