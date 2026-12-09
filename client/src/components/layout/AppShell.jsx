// The frame around every signed-in screen, laid out across the width like a university portal:
//   a masthead (the system, notifications, the user's account), a navigation bar across the screen
//   with the user's menu, and the page below. The header is a translucent layer the page scrolls under.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../session/SessionContext.jsx';
import { useNotifications } from '../../session/NotificationsContext.jsx';
import { useMessages } from '../../session/MessagesContext.jsx';
import { menuFor, ROLE_LABELS } from '../../session/menu.js';
import { createSpring, prefersReducedMotion, SPRINGS } from '../../lib/motion.js';
import { Icon } from '../ui/Icon.jsx';
import { useTheme } from '../../lib/theme.js';
import { TableFitContext } from '../ui/DataTable.jsx';
import logo from '../../assets/guc-logo.png';
import { rememberReturnTo } from './FocusLayout.jsx';
import { ChatWidget } from '../chatbot/ChatWidget.jsx';
import './AppShell.css';

export function AppShell() {
  const { user, studentType } = useSession();
  const { unreadCount = 0 } = useNotifications() ?? {};
  // Advisor chat: advisors and advising students; the count is conversations with unread messages
  const { canChat = false, unreadConversations = 0 } = useMessages() ?? {};
  const location = useLocation();
  // Profile lives in the account menu (top right), so the bar leaves it out. The role menus in
  // session/menu.js keep it: their first item is still where each role lands after signing in
  const menu = useMemo(
    () => menuFor(user.role, studentType).filter((item) => item.id !== 'profile'),
    [user.role, studentType]
  );

  const [stuck, setStuck] = useState(false);
  const sentinelRef = useRef(null);
  const topRef = useRef(null);

  // Scroll edge (§12): the menu bar shows its shadow only once it has stuck under the top bar.
  // The sentinel sits right above the menu bar; it counts as gone once it passes under the top bar
  // (measured, since the top bar is shorter on phones).
  useEffect(() => {
    let observer;
    const watch = () => {
      const height = topRef.current.offsetHeight;
      // The menu bar sticks exactly at the top bar's bottom edge (AppShell.css)
      document.documentElement.style.setProperty('--shell-top-height', `${height}px`);
      observer?.disconnect();
      observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), {
        rootMargin: `-${height}px 0px 0px 0px`,
      });
      observer.observe(sentinelRef.current);
    };
    watch();
    const resize = new ResizeObserver(watch);
    resize.observe(topRef.current);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, []);

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>

      {/* Top bar: always in view. Translucent, so the photo slides under it as the page scrolls (§12) */}
      <header ref={topRef} className="shell-top">
        <div className="shell-masthead shell-width">
          <NavLink to="/" className="shell-brand" aria-label="Advisely, home">
            {/* Decorative: the link's label already says "Advisely, home" */}
            <img src={logo} alt="" className="shell-brand-mark" />
            <span className="shell-brand-text">
              <span className="shell-brand-name">Advisely</span>
              <span className="shell-brand-tag">German University in Cairo · Academic Advising</span>
            </span>
          </NavLink>

          <div className="shell-tools">
            {canChat && (
              <NavLink
                to="/messages"
                className="shell-icon-button"
                aria-label={`Messages${unreadConversations ? `, ${unreadConversations} unread` : ''}`}
                title="Messages"
              >
                <Icon name="messages" size={20} />
                {unreadConversations > 0 && <span className="shell-count">{unreadConversations > 9 ? '9+' : unreadConversations}</span>}
              </NavLink>
            )}
            <NavLink
              to="/notifications"
              onClick={() => rememberReturnTo(location.pathname + location.search)}
              className="shell-icon-button"
              aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
            >
              <Icon name="notifications" size={20} />
              {unreadCount > 0 && <span className="shell-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </NavLink>
            <AccountMenu user={user} studentType={studentType} />
          </div>
        </div>
      </header>

      <span ref={sentinelRef} className="shell-sentinel" aria-hidden="true" />

      {/* The menu bar: sticks right under the top bar once the photo has scrolled away */}
      <div className={`shell-menubar${stuck ? ' is-stuck' : ''}`}>
        <MainNav menu={menu} pathname={location.pathname} />
      </div>

      <main id="main" className="shell-content shell-width" tabIndex={-1}>
        {/* The Administrator's tables fit their columns to their content (the spare width on the right) */}
        <TableFitContext.Provider value={user.role === 'administrator'}>
          <Outlet />
        </TableFitContext.Provider>
      </main>

      {/* The students' help assistant, on every page of the menu (docs/CHATBOT_IMPLEMENTATION.md) */}
      {user.role === 'student' && <ChatWidget studentType={studentType} userName={user.name} />}
    </div>
  );
}

// ---------- The navigation bar across the screen ----------
// The current page is marked by an indicator that slides from item to item on springs (§3, §8):
// its position and width are two independent springs, so a quick second click redirects it smoothly.
// On narrow screens the bar scrolls sideways; its edges fade where more items continue (§12).
function MainNav({ menu, pathname }) {
  const listRef = useRef(null);
  const indicatorRef = useRef(null);
  const springs = useRef(null);
  const placed = useRef(false);
  const [edges, setEdges] = useState({ start: false, end: false });

  // The indicator: a fixed-width bar moved with translate and scaleX (compositor-only, §11)
  useLayoutEffect(() => {
    const bar = indicatorRef.current;
    const state = { x: 0, w: 0 };
    const draw = () => {
      bar.style.transform = `translate3d(${state.x}px, 0, 0) scaleX(${state.w / 100})`;
    };
    springs.current = {
      x: createSpring(0, (value) => {
        state.x = value;
        draw();
      }),
      w: createSpring(0, (value) => {
        state.w = value;
        draw();
      }),
    };
    return () => {
      springs.current.x.stop();
      springs.current.w.stop();
    };
  }, []);

  // Move it under the current page's item whenever the page changes
  useLayoutEffect(() => {
    const list = listRef.current;
    const bar = indicatorRef.current;
    const active = list.querySelector('[aria-current="page"]');
    if (!active) {
      bar.style.opacity = '0';
      placed.current = false;
      return;
    }
    bar.style.opacity = '1';
    const { x, w } = springs.current;
    if (!placed.current) {
      // First time (or coming from a page outside the menu): appear in place, don't slide in
      x.set(active.offsetLeft);
      w.set(active.offsetWidth);
      placed.current = true;
    } else {
      x.to(active.offsetLeft, SPRINGS.default);
      w.to(active.offsetWidth, SPRINGS.default);
    }
    // Keep the current item visible when the bar scrolls sideways
    active.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [pathname, menu]);

  // Fade the edges only where there is more to scroll to, and keep the indicator in place on resize
  useEffect(() => {
    const list = listRef.current;
    const updateEdges = () => {
      setEdges({
        start: list.scrollLeft > 2,
        end: list.scrollLeft + list.clientWidth < list.scrollWidth - 2,
      });
    };
    // The indicator lives inside the scrolling list, so scrolling never moves it; a resize can
    const onResize = () => {
      updateEdges();
      const active = list.querySelector('[aria-current="page"]');
      if (active && springs.current) {
        springs.current.x.set(active.offsetLeft);
        springs.current.w.set(active.offsetWidth);
      }
    };
    updateEdges();
    list.addEventListener('scroll', updateEdges, { passive: true });
    const observer = new ResizeObserver(onResize);
    observer.observe(list);
    return () => {
      list.removeEventListener('scroll', updateEdges);
      observer.disconnect();
    };
  }, [menu]);

  return (
    <nav className="shell-nav-bar" aria-label="Main menu">
      <div
        className={`shell-nav shell-width${edges.start ? ' fade-start' : ''}${edges.end ? ' fade-end' : ''}`}
      >
        <div ref={listRef} className="shell-nav-list">
          {menu.map((item) =>
            item.children ? (
              <NavGroup key={item.id} group={item} pathname={pathname} />
            ) : (
              <NavLink key={item.id} to={item.to} className="shell-nav-link" data-testid={item.testId} end={item.to === '/' || item.to === '/schedule'}>
                <Icon name={item.icon} size={17} />
                <span>{item.label}</span>
              </NavLink>
            )
          )}
          <span ref={indicatorRef} className="shell-nav-indicator" aria-hidden="true" />
        </div>
      </div>
    </nav>
  );
}

// ---------- A group in the navigation bar (e.g. Payments → Payment history, Payment requests) ----------
// Hovering opens its pages under it; a click or a tap does too (touch has no hover), and Enter, Space
// or ↓ open it from the keyboard. It counts as the current item while one of its pages is open.
// The bar scrolls sideways and fades its edges, which would clip anything inside it, so the menu is
// drawn at the top of the page (a portal) right under its button.
const HOVER_CLOSE_MS = 180;

function NavGroup({ group, pathname }) {
  const [state, setState] = useState('closed'); // closed | open | closing
  const [place, setPlace] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const closeTimer = useRef(null);
  // Opened by hovering: leaving closes it. Opened by a click: it stays until a click elsewhere.
  const openedBy = useRef(null);
  const open = state === 'open';
  const active = group.children.some((child) => pathname === child.to || pathname.startsWith(`${child.to}/`));

  const cancelClose = () => clearTimeout(closeTimer.current);
  const show = (by) => {
    cancelClose();
    openedBy.current = by;
    setState('open');
  };
  const hide = (returnFocus = false) => {
    cancelClose();
    setState((s) => (s === 'open' ? 'closing' : s));
    if (returnFocus) buttonRef.current?.focus();
  };

  // Placed under the button, kept there while the page or the bar scrolls
  useLayoutEffect(() => {
    if (state === 'closed') return undefined;
    const placeMenu = () => {
      const rect = buttonRef.current.getBoundingClientRect();
      setPlace({ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - 248)) });
    };
    placeMenu();
    window.addEventListener('scroll', placeMenu, true);
    window.addEventListener('resize', placeMenu);
    return () => {
      window.removeEventListener('scroll', placeMenu, true);
      window.removeEventListener('resize', placeMenu);
    };
  }, [state]);

  // The closing animation plays, then the menu is removed
  useEffect(() => {
    if (state !== 'closing') return undefined;
    const timer = setTimeout(() => setState('closed'), prefersReducedMotion() ? 0 : 140);
    return () => clearTimeout(timer);
  }, [state]);

  // Escape or a click outside closes it
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && hide(true);
    const onPointer = (event) => {
      if (!buttonRef.current.contains(event.target) && !menuRef.current?.contains(event.target)) hide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  // Going to another page closes it
  useEffect(() => {
    hide();
  }, [pathname]);

  useEffect(() => cancelClose, []);

  const onHoverEnter = (event) => event.pointerType === 'mouse' && show(openedBy.current === 'click' && open ? 'click' : 'hover');
  const onHoverLeave = (event) => {
    if (event.pointerType !== 'mouse' || openedBy.current !== 'hover') return;
    cancelClose();
    closeTimer.current = setTimeout(() => hide(), HOVER_CLOSE_MS);
  };

  const focusItem = (index) => {
    const items = menuRef.current?.querySelectorAll('[role="menuitem"]');
    if (!items?.length) return;
    items[(index + items.length) % items.length].focus();
  };

  const onButtonKey = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      show('click');
      requestAnimationFrame(() => focusItem(0));
    }
  };

  const onMenuKey = (event) => {
    const items = [...menuRef.current.querySelectorAll('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusItem(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusItem(index - 1);
    } else if (event.key === 'Tab') {
      hide();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`shell-nav-link shell-nav-group${open ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={active ? 'page' : undefined}
        data-testid={group.testId}
        onClick={() => (open && openedBy.current === 'click' ? hide() : show('click'))}
        onKeyDown={onButtonKey}
        onPointerEnter={onHoverEnter}
        onPointerLeave={onHoverLeave}
      >
        <Icon name={group.icon} size={17} />
        <span>{group.label}</span>
        <Icon name="chevron-down" size={14} className="shell-nav-group-chevron" />
      </button>

      {state !== 'closed' &&
        place &&
        createPortal(
          <div
            ref={menuRef}
            className={`shell-nav-menu${state === 'closing' ? ' is-closing' : ''}`}
            style={{ top: place.top, left: place.left }}
            role="menu"
            aria-label={group.label}
            onPointerEnter={(event) => event.pointerType === 'mouse' && cancelClose()}
            onPointerLeave={onHoverLeave}
            onKeyDown={onMenuKey}
          >
            {group.children.map((child) => (
              <NavLink
                key={child.id}
                to={child.to}
                role="menuitem"
                className="shell-nav-menu-item"
                data-testid={child.testId}
                onClick={() => hide()}
              >
                <Icon name={child.icon} size={18} />
                {child.label}
              </NavLink>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}

// ---------- The account menu ----------
// Opens from its own button (§7: transform-origin at the trigger) and materializes (§12).
// Closing follows the same path back, quicker. Escape or a click outside closes it.
function AccountMenu({ user, studentType }) {
  const { logout } = useSession();
  const { theme, toggle: toggleTheme } = useTheme();
  const dark = theme === 'dark';
  const location = useLocation();
  const [state, setState] = useState('closed'); // closed | open | closing
  const [loggingOut, setLoggingOut] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const open = state === 'open';

  const close = (returnFocus = true) => {
    setState((s) => (s === 'open' ? 'closing' : s));
    if (returnFocus) buttonRef.current?.focus();
  };

  // The closing animation plays, then the menu is removed
  useEffect(() => {
    if (state !== 'closing') return undefined;
    const timer = setTimeout(() => setState('closed'), prefersReducedMotion() ? 0 : 160);
    return () => clearTimeout(timer);
  }, [state]);

  // Escape, a click outside, or going to another page closes it
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === 'Escape' && close();
    const onPointer = (event) => !rootRef.current.contains(event.target) && close(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  useEffect(() => {
    close(false);
  }, [location.pathname]);

  async function onLogout() {
    setLoggingOut(true);
    await logout();
  }

  return (
    <div className="account" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="account-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setState(open ? 'closing' : 'open')}
      >
        <span className="account-avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="account-button-text">
          <span className="account-name">{user.name}</span>
          <span className="account-role">
            {user.role === 'student' && studentType === 'advising' ? 'Advising student' : ROLE_LABELS[user.role]}
          </span>
        </span>
        <Icon name="chevron-down" size={16} className="account-chevron" />
      </button>

      {state !== 'closed' && (
        <div className={`account-menu${state === 'closing' ? ' is-closing' : ''}`} role="menu">
          <div className="account-menu-head">
            <span className="account-menu-name">{user.name}</span>
            <span className="account-menu-email">{user.email}</span>
          </div>
          <NavLink to="/profile" className="account-menu-item" role="menuitem">
            <Icon name="profile" size={18} />
            Profile
          </NavLink>
          {/* The appearance: a switch, so the menu stays open and the change shows at once */}
          <button
            type="button"
            className="account-menu-item account-menu-theme"
            role="menuitemcheckbox"
            aria-checked={dark}
            onClick={toggleTheme}
            data-testid="theme-toggle"
          >
            <Icon name={dark ? 'moon' : 'sun'} size={18} />
            Dark mode
            <span className="account-switch" aria-hidden="true" />
          </button>
          <button type="button" className="account-menu-item" role="menuitem" onClick={onLogout} disabled={loggingOut}>
            <Icon name="logout" size={18} />
            {loggingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}

function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
}
