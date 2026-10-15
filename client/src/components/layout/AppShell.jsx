import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { crumbsFor, menuFor, ROLE_LABELS, sectionsOf } from '../../session/menu.js';
import { Icon } from '../ui/Icon.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useNotifications } from '../../pages/notifications/NotificationsContext.jsx';
import { PageTitleContext } from './PageTitle.jsx';
import './AppShell.css';

// "Mariam Adel Hassan" → "MH"
function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
}

const COLLAPSE_KEY = 'advisely.menu';

// The saved choice, else open on wide screens and collapsed on laptops. Storage can be blocked
// (private windows), so every read and write is guarded.
export function initialCollapsed() {
  try {
    const saved = localStorage.getItem(COLLAPSE_KEY);
    if (saved) return saved === 'collapsed';
  } catch {
    // fall through to the screen-size default
  }
  return typeof window !== 'undefined' && !window.matchMedia('(min-width: 1280px)').matches;
}

// The frame around every logged-in page: role menu on the left, top bar with breadcrumbs, the bell
// and Logout. On desktop the menu can be collapsed to a rail of icons (the toggle at its foot); the
// rail opens over the page on hover or keyboard focus. On phones it is a drawer from the top bar.
// The bell shows the unread count from NotificationsProvider, which wraps the shell.
export function AppShell() {
  const { user, studentType, logout } = useSession();
  const { unreadCount } = useNotifications();
  const toast = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  // The name a details page gave itself (usePageTitle), shown instead of "Details"
  const [recordLabel, setRecordLabel] = useState(null);
  const location = useLocation();
  const items = menuFor(user.role, studentType);
  const sections = sectionsOf(items);
  const crumbs = crumbsFor(location.pathname).map((crumb, index, all) =>
    index === all.length - 1 && crumb.label === 'Details' && recordLabel ? { label: recordLabel } : crumb,
  );
  // "Courses", or "Courses · Edit" on a page under it
  const pageLabel =
    crumbs
      .slice(1)
      .map((crumb) => crumb.label)
      .join(' · ') || null;

  // Close the drawer after moving to another page
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  // Each page names its browser tab, so history and tab switching say where you are
  useEffect(() => {
    document.title = pageLabel ? `${pageLabel} · Advisely` : 'Advisely · GUC Academic Advising';
  }, [pageLabel]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (event) => event.key === 'Escape' && setDrawerOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  function toggleCollapsed() {
    setCollapsed((was) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, was ? 'expanded' : 'collapsed');
      } catch {
        // the choice just is not remembered
      }
      return !was;
    });
  }

  async function handleLogout() {
    setLoggingOut(true);
    // A delete still waiting on its Undo is sent while the session can still authorise it
    await toast.flush();
    await logout();
  }

  return (
    <PageTitleContext.Provider value={setRecordLabel}>
      <div className={`shell ${drawerOpen ? 'is-drawer-open' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
        <a href="#main" className="shell-skip">
          Skip to content
        </a>

        <aside className="shell-sidebar" aria-label="Main menu" data-testid="shell-sidebar">
          <div className="shell-brand">
            <span className="shell-brand-mark" aria-hidden="true">
              A
            </span>
            <span className="shell-brand-text">
              <span className="shell-brand-name">Advisely</span>
              <span className="shell-brand-tag">GUC advising</span>
            </span>
            <button type="button" className="shell-icon-button shell-drawer-close" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
              <Icon name="close" />
            </button>
          </div>
          <nav className="shell-nav-wrap">
            {sections.map((section) => (
              <div className="shell-nav-section" key={section.title ?? 'home'}>
                {section.title && (
                  <p className="shell-nav-heading" aria-hidden="true">
                    {section.title}
                  </p>
                )}
                <ul className="shell-nav" aria-label={section.title ?? 'Home'}>
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <NavLink
                        to={item.to}
                        // An entry under another one (/templates/assign under /templates) is the only one marked
                        end={items.some((other) => other.to.startsWith(`${item.to}/`) && location.pathname.startsWith(other.to))}
                        className="shell-nav-link"
                        data-testid={item.testId}
                        title={item.label}
                      >
                        <Icon name={item.icon} />
                        <span className="shell-nav-label">{item.label}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <button
            type="button"
            className="shell-collapse"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
            data-testid="shell-collapse"
          >
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} />
            <span className="shell-collapse-label">{collapsed ? 'Expand menu' : 'Collapse menu'}</span>
          </button>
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

            {crumbs.length > 0 && (
              <nav className="shell-crumbs" aria-label="Breadcrumb" data-testid="shell-crumbs">
                <ol>
                  {crumbs.map((crumb, index) => {
                    const last = index === crumbs.length - 1;
                    return (
                      <li key={`${crumb.label}-${index}`}>
                        {crumb.to && !last ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current={last ? 'page' : undefined}>{crumb.label}</span>}
                        {!last && <Icon name="chevronRight" size={14} className="shell-crumb-sep" />}
                      </li>
                    );
                  })}
                </ol>
              </nav>
            )}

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

            <Link
              to="/profile"
              className="shell-user"
              data-testid="shell-user"
              aria-label={`${user.name}, ${ROLE_LABELS[user.role] ?? user.role}. Open profile`}
            >
              <span className="shell-avatar" aria-hidden="true">
                {initialsOf(user.name)}
              </span>
              <span className="shell-user-text">
                <span className="shell-user-name">{user.name}</span>
                <span className="shell-user-role">{ROLE_LABELS[user.role] ?? user.role}</span>
              </span>
            </Link>

            <button type="button" className="btn btn-ghost btn-sm shell-logout" onClick={handleLogout} disabled={loggingOut} data-testid="shell-logout">
              <Icon name="logout" size={18} />
              <span className="shell-logout-label">Log out</span>
            </button>
          </header>

          <main id="main" className="shell-content" tabIndex={-1}>
            <Outlet />
          </main>
        </div>
      </div>
    </PageTitleContext.Provider>
  );
}
