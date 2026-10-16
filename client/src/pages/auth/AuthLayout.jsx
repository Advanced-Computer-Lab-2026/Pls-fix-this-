import { AuthBackdrop } from './AuthBackdrop.jsx';
import './auth.css';

// The frame for the pages a guest sees (login, reset password): the brand gradient fills the
// screen behind a lattice that lights up around the pointer (AuthBackdrop), and over it the
// wordmark and one white card. The same on every screen size; the card simply narrows.
export function AuthLayout({ title, subtitle, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <AuthBackdrop />
      <div className="auth-inner">
        <div className="auth-brand">
          <span className="auth-brand-name">Advisely</span>
          <span className="auth-brand-tag">German University in Cairo · Academic Advising</span>
        </div>
        <section className="auth-card">
          <header className="auth-header">
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </header>
          {children}
        </section>
        <p className="auth-footnote">Can't sign in? Contact the Academic Advising Office.</p>
      </div>
    </main>
  );
}
