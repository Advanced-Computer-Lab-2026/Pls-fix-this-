import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '../ui/Icon.jsx';
import { iconForPath } from '../../session/menu.js';

// The top of a screen (§16 wayfinding): where am I (the title), how do I go back (back link),
// and what can I do here (actions).
// Top-level pages (no back link) show their menu icon in a tinted tile beside the title.
export function PageHeader({ title, subtitle, back, actions }) {
  const { pathname } = useLocation();
  const icon = back ? null : iconForPath(pathname);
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
        <div className="page-header-main">
          {icon && (
            <span className="page-header-icon" aria-hidden="true">
              <Icon name={icon} size={22} />
            </span>
          )}
          <div className="page-header-text">
            <h1 className="page-title">{title}</h1>
            {subtitle && <p className="page-subtitle text-callout text-secondary">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
    </header>
  );
}
