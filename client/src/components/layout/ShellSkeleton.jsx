import { initialCollapsed } from './AppShell.jsx';
import './AppShell.css';

// What a reload shows while the session is restored: the outline of the app frame (menu, top bar,
// a title and a block of content), so the page does not flash blank and then jump into place.
export function ShellSkeleton() {
  return (
    <div className={`shell shell-skeleton ${initialCollapsed() ? 'is-collapsed' : ''}`} role="status" aria-label="Loading your session">
      <aside className="shell-sidebar" aria-hidden="true">
        <div className="shell-brand">
          <span className="shell-brand-mark">A</span>
        </div>
      </aside>
      <div className="shell-main" aria-hidden="true">
        <div className="shell-topbar" />
        <div className="shell-content">
          <span className="datatable-skeleton shell-skeleton-title" />
          <span className="datatable-skeleton shell-skeleton-line" />
          <div className="panel shell-skeleton-panel" />
        </div>
      </div>
    </div>
  );
}
