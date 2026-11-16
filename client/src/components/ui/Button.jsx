import { Link } from 'react-router-dom';
import { Icon } from './Icon.jsx';
import { Spinner } from './Spinner.jsx';
import './Button.css';

// variant: primary (starts or opens something) | secondary | plain (no fill until hovered) | destructive
//          | success (green: every approve, accept, confirm or save action)
// size: md | sm. icon: an Icon name shown before the label.
// iconOnly: shows just the icon; `label` is then required and becomes its accessible name.
// to: renders a router link styled as a button.
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconOnly = false,
  label,
  loading = false,
  disabled = false,
  to,
  type = 'button',
  className = '',
  children,
  ...rest
}) {
  const classes = ['btn', `btn-${variant}`, `btn-${size}`, iconOnly && 'btn-icon-only', className]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      {loading ? <Spinner size={16} label="Working" /> : icon && <Icon name={icon} size={size === 'sm' ? 16 : 18} />}
      {iconOnly ? <span className="visually-hidden">{label}</span> : children}
    </>
  );

  if (to && !disabled) {
    return (
      <Link to={to} className={classes} aria-label={iconOnly ? label : undefined} {...rest}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type={type}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      aria-label={iconOnly ? label : undefined}
      {...rest}
    >
      {content}
    </button>
  );
}
