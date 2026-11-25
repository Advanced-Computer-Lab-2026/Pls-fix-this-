// A full screen of its own (the notifications): the top bar with the logo and a Close button, and no
// menu bar, so it reads as a separate screen rather than another tab. Close returns to the screen the
// user opened it from (remembered by AppShell when the bell is clicked), or Home.
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Icon } from '../ui/Icon.jsx';
import logo from '../../assets/guc-logo.png';
import './AppShell.css';

const RETURN_KEY = 'focus.returnTo';

export function rememberReturnTo(path) {
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // storage blocked: Close falls back to Home
  }
}

function returnTo() {
  try {
    return sessionStorage.getItem(RETURN_KEY) || '/';
  } catch {
    return '/';
  }
}

// closable: false leaves out the Close button, for a screen that has its own way back
export function FocusLayout({ closable = true }) {
  const navigate = useNavigate();

  return (
    <div className="shell shell-focus">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="shell-top">
        <div className="shell-masthead shell-width">
          <NavLink to="/" className="shell-brand" aria-label="Advisely, home">
            <img src={logo} alt="" className="shell-brand-mark" />
            <span className="shell-brand-text">
              <span className="shell-brand-name">Advisely</span>
              <span className="shell-brand-tag">German University in Cairo · Academic Advising</span>
            </span>
          </NavLink>
          {closable && (
            <div className="shell-tools">
              <button
                type="button"
                className="btn btn-secondary btn-sm shell-focus-close"
                onClick={() => navigate(returnTo())}
                data-testid="focus-close"
              >
                <Icon name="close" size={16} />
                Close
              </button>
            </div>
          )}
        </div>
      </header>
      <main id="main" className="shell-content shell-width" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
