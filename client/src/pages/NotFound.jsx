import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="page" data-testid="notfound-page">
      <header className="page-header">
        <div>
          <h1>Page not found</h1>
          <p>The address may be mistyped, or the page may have moved.</p>
        </div>
      </header>
      <p>
        <Link to="/">Go to your home page</Link>
      </p>
    </div>
  );
}
