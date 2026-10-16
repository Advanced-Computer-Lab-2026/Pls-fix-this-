import './auth.css';

// The frame for the pages a guest sees (login, reset password), like a university sign-in page: the
// institution on an ink panel, the form on paper beside it. On phones only the form, under the brand.
export function AuthLayout({ title, subtitle, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <section className="auth-aside" aria-hidden="true">
        <span className="auth-aside-name">Advisely</span>
        <div className="auth-aside-block">
          <p className="auth-aside-uni">German University in Cairo</p>
          <p className="auth-aside-office">Academic Advising &amp; Scheduling</p>
        </div>
      </section>

      <div className="auth-panel">
        <div className="auth-inner">
          <div className="auth-brand">
            <span className="auth-brand-name">Advisely</span>
            <span className="auth-brand-tag">German University in Cairo</span>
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
      </div>
    </main>
  );
}
