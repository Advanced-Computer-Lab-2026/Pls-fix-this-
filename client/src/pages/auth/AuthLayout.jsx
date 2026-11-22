import campus from '../../assets/guc-campus.jpg';
import logo from '../../assets/guc-logo.png';
import './auth.css';

// The frame for the pages a guest sees (login, reset password): the logo and name, then one card
// over the softly tinted campus photo, in the same light surfaces as the app. Nothing behind the
// form moves (§14: no full-screen moving backgrounds). The card holds the title, the form, and an
// optional `footer` under a hairline for the one secondary link.
export function AuthLayout({ title, subtitle, footer, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <div className="auth-photo" aria-hidden="true">
        <img src={campus} alt="" decoding="async" />
      </div>
      <div className="auth-inner">
        <div className="auth-brand">
          <img src={logo} alt="" className="auth-brand-mark" />
          <span className="auth-brand-name">Advisely</span>
          <span className="auth-brand-tag">German University in Cairo · Academic Advising</span>
        </div>
        <section className="auth-card" aria-labelledby="auth-title">
          <header className="auth-card-head">
            <h1 id="auth-title">{title}</h1>
            {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          </header>
          {children}
          {footer && <div className="auth-card-foot">{footer}</div>}
        </section>
        <p className="auth-footnote">Can't sign in? Contact the Academic Advising Office.</p>
      </div>
    </main>
  );
}
