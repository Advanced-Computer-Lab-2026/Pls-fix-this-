import './AppShell.css';

// What a reload shows while the session is restored: the outline of the portal frame (header,
// menu bar, a title and a block of content), so the page does not flash blank and then jump.
export function ShellSkeleton() {
  return (
    <div className="shell shell-skeleton" role="status" aria-label="Loading your session">
      <header className="shell-header" aria-hidden="true">
        <div className="shell-header-inner">
          <span className="shell-brand-name" style={{ color: 'var(--white)' }}>
            Advisely
          </span>
        </div>
      </header>
      <div className="shell-nav shell-nav-placeholder" aria-hidden="true" />
      <div className="shell-content" aria-hidden="true">
        <span className="datatable-skeleton shell-skeleton-title" />
        <span className="datatable-skeleton shell-skeleton-line" />
        <div className="panel shell-skeleton-panel" />
      </div>
    </div>
  );
}
