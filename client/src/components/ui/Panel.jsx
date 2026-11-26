import { Icon } from './Icon.jsx';
import './Panel.css';

// A surface that groups related content (§16 grouping): an optional header with a title and actions.
//   headingLevel: the title's heading level (2 by default; 3 for a panel under a section heading)
export function Panel({ title, description, actions, padded = true, children, className = '', headingLevel = 2 }) {
  const Heading = `h${headingLevel}`;
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <header className="panel-header">
          <div className="panel-heading">
            {title && <Heading className="text-title3">{title}</Heading>}
            {description && <p className="text-footnote text-secondary">{description}</p>}
          </div>
          {actions && <div className="panel-actions">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'panel-body' : undefined}>{children}</div>
    </section>
  );
}

// Status shown as text on a soft colour: neutral | accent | success | warning | danger
export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

// What a screen shows when there is nothing to show, and what to do about it
export function EmptyState({ icon = 'info', title, children, action }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">
        <Icon name={icon} size={24} />
      </span>
      <h3 className="text-title3">{title}</h3>
      {children && <p className="text-callout text-secondary">{children}</p>}
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}
