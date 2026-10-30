import { WordBackground } from './WordBackground.jsx';
import { WORDS } from '../../data/words.js';
import './auth.css';

// The frame for the pages a guest sees (login, reset password): the wordmark, then one card over
// a field of GUC course names that light up in emerald around the pointer. The card holds the title,
// the form, and an optional `footer` under a hairline for the one secondary link.
export function AuthLayout({ title, subtitle, footer, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <WordBackground words={WORDS} />
      <div className="auth-inner">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            A
          </span>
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
