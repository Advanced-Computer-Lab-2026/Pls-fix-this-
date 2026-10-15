import { Spinner } from './Spinner.jsx';
import './Button.css';

// variant: primary | secondary | danger | danger-outline | ghost. size: md | sm
// Anything that deletes, removes or deactivates is red: danger for the main action of a page or
// dialog, danger-outline inside rows and toolbars where a solid red block would shout.
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  type = 'button',
  testId,
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      type={type}
      className={`btn btn-${variant} btn-${size} ${className}`.trim()}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-testid={testId}
      {...rest}
    >
      {loading && <Spinner size={14} label="Working" />}
      {children}
    </button>
  );
}
