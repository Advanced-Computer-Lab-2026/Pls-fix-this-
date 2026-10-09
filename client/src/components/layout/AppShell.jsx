import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { menuFor, ROLE_LABELS } from '../../session/menu.js';
import { Icon } from '../ui/Icon.jsx';
import { useNotifications } from '../../pages/notifications/NotificationsContext.jsx';
import './AppShell.css';

// The frame around every logged-in page: role menu on the left, top bar with the bell and Logout.
// On desktop the menu is a rail of icons that opens over the page on hover (or keyboard focus) and
// closes when the cursor leaves. On phones it is a drawer opened from the top bar.
// The bell shows the unread count from NotificationsProvider, which wraps the shell.
export function AppShell() {
  const { user, studentType, logout } = useSession();
  const { unreadCount } = useNotifications();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const location = useLocation();
  const items = menuFor(user.role, studentType);

  // Close the drawer after moving to another page
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (event) => event.key === 'Escape' && setDrawerOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  async function handleLogout() {
    setLoggingOut(true);
    await logout();
  }

  return (
    <div className={`shell ${drawerOpen ? 'is-drawer-open' : ''}`}>
      <a href="#main" className="shell-skip">
        Skip to content
      </a>

      <aside className="shell-sidebar" aria-label="Main menu" data-testid="shell-sidebar">
        <div className="shell-brand">
          <span className="shell-brand-mark" aria-hidden="true">
            A
          </span>
          <span className="shell-brand-name">Advisely</span>
          <button
            type="button"
            className="shell-icon-button shell-drawer-close"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
          >
            <Icon name="close" />
          </button>
        </div>
        <nav>
          <ul className="shell-nav">
            {items.map((item) => (
              <li key={item.id}>
                <NavLink
                  to={item.to}
                  // An entry under another one (/templates/assign under /templates) is the only one marked
                  end={items.some((other) => other.to.startsWith(`${item.to}/`) && location.pathname.startsWith(other.to))}
                  className="shell-nav-link"
                  data-testid={item.testId}
                >
                  <Icon name={item.icon} />
                  <span className="shell-nav-label">{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="shell-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />

      <div className="shell-main">
        <header className="shell-topbar">
          <button
            type="button"
            className="shell-icon-button shell-menu-button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            aria-expanded={drawerOpen}
            data-testid="shell-menu-button"
          >
            <Icon name="menu" />
          </button>

          <div className="shell-topbar-spacer" />

          <Link
            to="/notifications"
            className="shell-icon-button shell-bell"
            aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
            data-testid="shell-bell"
          >
            <Icon name="notifications" />
            {unreadCount > 0 && (
              <span className="shell-bell-count tabular" data-testid="shell-bell-count">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>

          <div className="shell-user" data-testid="shell-user">
            <span className="shell-user-name">{user.name}</span>
            <span className="shell-user-role">{ROLE_LABELS[user.role] ?? user.role}</span>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-sm shell-logout"
            onClick={handleLogout}
            disabled={loggingOut}
            data-testid="shell-logout"
          >
            <Icon name="logout" size={18} />
            <span className="shell-logout-label">Log out</span>
          </button>
        </header>

        <main id="main" className="shell-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
