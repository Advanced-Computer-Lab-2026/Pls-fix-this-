import { WordBackground } from './WordBackground.jsx';
import { WORDS } from '../../data/words.js';
import './auth.css';

// The frame for the pages a guest sees (login, reset password): the wordmark above one layered
// card, over a field of GUC course names that light up in gold around the pointer. The card has a
// header strip (title, optional `meta` on the right), the page's content on the white inner panel,
// and an optional `footer` strip for a secondary link.
export function AuthLayout({ title, subtitle, meta, footer, testId, children }) {
  return (
    <main className="auth" data-testid={testId}>
      <WordBackground words={WORDS} />
      <div className="auth-inner">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            A
          </span>
          <span className="auth-brand-text">
            <span className="auth-brand-name">Advisely</span>
            <span className="auth-brand-tag">German University in Cairo · Academic Advising</span>
          </span>
        </div>
        <section className="auth-card">
          <header className="auth-card-head">
            <h1>{title}</h1>
            {meta}
          </header>
          <div className="auth-card-body">
            {subtitle && <p className="auth-subtitle">{subtitle}</p>}
            {children}
          </div>
          {footer && <div className="auth-card-foot">{footer}</div>}
        </section>
        <p className="auth-footnote">Can't sign in? Contact the Academic Advising Office.</p>
      </div>
    </main>
  );
}
