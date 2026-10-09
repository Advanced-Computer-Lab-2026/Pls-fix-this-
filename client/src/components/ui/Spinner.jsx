import './Spinner.css';

export function Spinner({ label = 'Loading', fullPage = false, size = 20 }) {
  const spinner = (
    <span className="spinner" role="status" style={{ width: size, height: size }}>
      <span className="visually-hidden">{label}</span>
    </span>
  );
  if (!fullPage) return spinner;
  return (
    <div className="spinner-page" data-testid="app-loading">
      {spinner}
    </div>
  );
}
