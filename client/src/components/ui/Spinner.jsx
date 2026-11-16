import './Spinner.css';

// A loading indicator. fullPage centres it in the window (e.g. while the session loads).
export function Spinner({ size = 20, label = 'Loading', fullPage = false }) {
  const spinner = (
    <span className="spinner" style={{ width: size, height: size }} role="status">
      <span className="visually-hidden">{label}</span>
    </span>
  );
  if (!fullPage) return spinner;
  return <div className="spinner-page">{spinner}</div>;
}

// A placeholder line shaped like the content that is loading, so the layout doesn't jump
export function Skeleton({ width = '60%', height = '0.875rem', radius }) {
  return <span className="skeleton" style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}
