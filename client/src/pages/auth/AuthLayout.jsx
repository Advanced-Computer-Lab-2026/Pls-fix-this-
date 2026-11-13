import { useEffect } from 'react';
import logo from '../../assets/guc-logo.png';
import './auth.css';

// The frame for signed-out screens: a single card in the middle of a calm page
export function AuthLayout({ title, subtitle, children }) {
  useEffect(() => {
    document.title = `${title} · Advisely`;
  }, [title]);

  return (
    <main className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <img src={logo} alt="" className="auth-brand-mark" />
          <span className="auth-brand-name">Advisely</span>
        </div>
        <header className="auth-head">
          <h1 className="text-title1">{title}</h1>
          {subtitle && <p className="text-callout text-secondary">{subtitle}</p>}
        </header>
        {children}
      </div>
    </main>
  );
}
