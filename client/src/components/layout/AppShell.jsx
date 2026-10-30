import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { crumbsFor, menuFor, ROLE_LABELS, sectionsOf } from '../../session/menu.js';
import { Icon } from '../ui/Icon.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useNotifications } from '../../pages/notifications/NotificationsContext.jsx';
import { PageTitleContext } from './PageTitle.jsx';
import { useDrawerMotion, useNavIndicator, useScrolledPast } from './shellMotion.js';
import './AppShell.css';

// "Mariam Adel Hassan" → "MH"
export function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
}

// How far the page scrolls before it runs under the sticky menu bar: the header's height
const headerHeight = () => document.querySelector('.shell-header')?.offsetHeight ?? 64;

// The account lives in the header (the name opens Profile), so Profile is not repeated in the menu
const IN_HEADER = new Set(['profile']);

// The frame around every logged-in page, like a university portal: an ink header with the brand,
// the bell and the account; under it a menu bar of the role's pages (the current one underlined in
// emerald); then breadcrumbs and the page. On phones the menu bar becomes a drawer from the left.
// The bell shows the unread count from NotificationsProvider, which wraps the shell.
export function AppShell() {
  const { user, studentType, logout } = useSession();
  const { unreadCount } = useNotifications();
  const toast = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  // The name a details page gave itself (usePageTitle), shown instead of "Details"
  const [recordLabel, setRecordLabel] = useState(null);
  const location = useLocation();
  const items = menuFor(user.role, studentType);
  const sections = sectionsOf(items.filter((item) => !IN_HEADER.has(item.id))).filter((section) => section.items.length > 0);
  const crumbs = crumbsFor(location.pathname).map((crumb, index, all) =>
    index === all.length - 1 && crumb.label === 'Details' && recordLabel ? { label: recordLabel } : crumb,
  );
  // "Courses", or "Courses · Edit" on a page under it
  const pageLabel =
    crumbs
      .slice(1)
      .map((crumb) => crumb.label)
      .join(' · ') || null;
  const roleLabel = ROLE_LABELS[user.role] ?? user.role;
  const shellRef = useRef(null);
  const navRef = useRef(null);
  const listRef = useRef(null);
  const backdropRef = useRef(null);
  const indicatorRef = useRef(null);
  useDrawerMotion({ shellRef, navRef, backdropRef, open: drawerOpen, setOpen: setDrawerOpen });
  useNavIndicator({ listRef, indicatorRef, pathname: location.pathname });
  useScrolledPast(shellRef, headerHeight);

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

  async function handleLogout() {
    setLoggingOut(true);
    // A delete still waiting on its Undo is sent while the session can still authorise it
    await toast.flush();
    await logout();
  }

  const navLink = (item) => (
    <NavLink
      to={item.to}
      // An entry under another one (/templates/assign under /templates) is the only one marked
      end={items.some((other) => other.to.startsWith(`${item.to}/`) && location.pathname.startsWith(other.to))}
      className="shell-nav-link"
      data-testid={item.testId}
    >
      <Icon name={item.icon} size={18} />
      <span>{item.label}</span>
    </NavLink>
  );

  // Home has no trail to show; every other page gets one (and a way back without the browser's button)
  const showCrumbs = crumbs.length > 0 && location.pathname !== '/home';

  return (
    <PageTitleContext.Provider value={setRecordLabel}>
      <div ref={shellRef} className={`shell ${drawerOpen ? 'is-drawer-open' : ''}`}>
        <a href="#main" className="shell-skip">
          Skip to content
        </a>

        <header className="shell-header">
          <div className="shell-header-inner">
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

            <Link to="/home" className="shell-brand" aria-label="Advisely home">
              <span className="shell-brand-name">Advisely</span>
              <span className="shell-brand-tag">German University in Cairo · Academic Advising</span>
            </Link>

            <div className="shell-header-spacer" />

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

            <Link to="/profile" className="shell-user" data-testid="shell-user" aria-label={`${user.name}, ${roleLabel}. Open your profile`}>
              <span className="shell-avatar" aria-hidden="true">
                {initialsOf(user.name)}
              </span>
              <span className="shell-user-text">
                <span className="shell-user-name">{user.name}</span>
                <span className="shell-user-role">{roleLabel}</span>
              </span>
            </Link>

            <button type="button" className="shell-logout" onClick={handleLogout} disabled={loggingOut} data-testid="shell-logout">
              <Icon name="logout" size={18} />
              <span className="shell-logout-label">Log out</span>
            </button>
          </div>
        </header>

        <div ref={backdropRef} className="shell-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />

        <nav ref={navRef} className="shell-nav" aria-label="Main menu" data-testid="shell-sidebar">
          <div className="shell-nav-drawer-head">
            <span className="shell-brand-name">Advisely</span>
            <button type="button" className="shell-icon-button shell-drawer-close" onClick={() => setDrawerOpen(false)} aria-label="Close menu">
              <Icon name="close" />
            </button>
          </div>
          <ul ref={listRef} className="shell-nav-list">
            {/* The emerald bar under the current page (menu bar only; see useNavIndicator) */}
            <li ref={indicatorRef} className="shell-nav-indicator" aria-hidden="true" />
            {sections.map((section, index) => (
              <Fragment key={section.title ?? 'home'}>
                {index > 0 && <li className="shell-nav-divider" aria-hidden="true" />}
                {section.title && (
                  <li className="shell-nav-heading" aria-hidden="true">
                    {section.title}
                  </li>
                )}
                {section.items.map((item) => (
                  <li key={item.id}>{navLink(item)}</li>
                ))}
              </Fragment>
            ))}
            <li className="shell-nav-divider shell-nav-drawer-only" aria-hidden="true" />
            <li className="shell-nav-heading shell-nav-drawer-only" aria-hidden="true">
              My account
            </li>
            <li className="shell-nav-drawer-only">
              <Link to="/profile" className="shell-nav-link">
                <Icon name="profile" size={18} />
                <span>Profile</span>
              </Link>
            </li>
          </ul>
        </nav>

        <main id="main" className="shell-content" tabIndex={-1}>
          {showCrumbs && (
            <nav className="shell-crumbs" aria-label="Breadcrumb" data-testid="shell-crumbs">
              <ol>
                <li>
                  <Link to="/home">Home</Link>
                  <Icon name="chevronRight" size={14} className="shell-crumb-sep" />
                </li>
                {crumbs
                  .filter((crumb) => crumb.label !== 'Advisely')
                  .map((crumb, index, shown) => {
                    const last = index === shown.length - 1;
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
          <Outlet />
        </main>
      </div>
    </PageTitleContext.Provider>
  );
}
