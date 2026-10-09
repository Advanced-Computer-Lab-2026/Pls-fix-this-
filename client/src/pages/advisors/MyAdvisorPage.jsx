// Req 15: an advising student sees their assigned advisor's name and GUC email
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner } from '../../components/ui';
import './advisors.css';

export function MyAdvisorPage() {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api
      .get('/advisors/mine')
      .then(({ data }) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  const advisor = result?.assignedAdvisor;

  return (
    <div className="page" data-testid="myadvisor-page">
      <header className="page-header">
        <div>
          <h1>My advisor</h1>
          <p>Your advisor builds your schedule with you and answers your requests.</p>
        </div>
      </header>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="myadvisor-error">
          {error}
        </p>
      )}

      {!result && !error && <Spinner label="Loading your advisor" />}

      {result && (
        <section className="panel my-advisor">
          {advisor ? (
            <>
              <span className="my-advisor-name" data-testid="myadvisor-name">
                {advisor.fullName}
              </span>
              <a href={`mailto:${advisor.gucEmail}`} data-testid="myadvisor-email">
                {advisor.gucEmail}
              </a>
            </>
          ) : (
            <p className="muted" data-testid="myadvisor-none">
              No advisor assigned yet. Your coordinator will assign one.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
