import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon.jsx';

// The top of a screen (§16 wayfinding): where am I (the title), how do I go back (back link),
// and what can I do here (actions).
export function PageHeader({ title, subtitle, back, actions }) {
  useEffect(() => {
    document.title = `${title} · Advisely`;
  }, [title]);

  return (
    <header className="page-header">
      {back && (
        <Link to={back.to} className="page-back">
          <Icon name="chevron-left" size={18} />
          {back.label}
        </Link>
      )}
      <div className="page-header-row">
        <div className="page-header-text">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="page-subtitle text-callout text-secondary">{subtitle}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </header>
  );
}
