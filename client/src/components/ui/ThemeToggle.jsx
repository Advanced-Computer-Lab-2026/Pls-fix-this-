// The light / dark switch: a sun in light, a moon in dark. The label says what a press does.
import { useTheme } from '../../lib/theme.js';
import { Icon } from './Icon.jsx';
import './ThemeToggle.css';

export function ThemeToggle({ className = '' }) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      onClick={toggle}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
    >
      <span className="theme-toggle-icon is-sun">
        <Icon name="sun" size={20} />
      </span>
      <span className="theme-toggle-icon is-moon">
        <Icon name="moon" size={20} />
      </span>
    </button>
  );
}
