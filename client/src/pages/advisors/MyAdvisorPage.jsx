// Req 15: an advising student sees their assigned advisor's name and GUC email.
// The advisor is one charcoal card: their initials, name and email, a link that starts an email
// and a button that copies the address. Without an advisor, a dashed card says one is coming.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Spinner, useToast } from '../../components/ui';
import { initialsOf } from '../../components/layout/AppShell.jsx';
import './advisors.css';

export function MyAdvisorPage() {
  const toast = useToast();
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

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(advisor.gucEmail);
      toast.success('Email address copied');
    } catch {
      toast.error('Could not copy the address. Select it and copy it instead.');
    }
  }

  return (
    <div className="page" data-testid="myadvisor-page">
      <header className="page-header">
        <div>
          <p className="page-eyebrow">Advising</p>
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

      {result &&
        (advisor ? (
          <section className="my-advisor-card" aria-label="Your advisor">
            <span className="my-advisor-ring" aria-hidden="true" />
            <span className="my-advisor-initials" aria-hidden="true">
              {initialsOf(advisor.fullName.replace(/^(dr|eng|prof)\.?\s+/i, ''))}
            </span>
            <div className="my-advisor-text">
              <span className="my-advisor-kicker">Your advisor</span>
              <span className="my-advisor-name" data-testid="myadvisor-name">
                {advisor.fullName}
              </span>
              <span className="my-advisor-email" data-testid="myadvisor-email">
                {advisor.gucEmail}
              </span>
              <div className="my-advisor-actions">
                <a href={`mailto:${advisor.gucEmail}`} className="my-advisor-send">
                  Send email
                </a>
                <button type="button" className="my-advisor-copy" onClick={copyEmail} data-testid="myadvisor-copy">
                  Copy email
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="my-advisor-none" data-testid="myadvisor-none">
            <span className="my-advisor-none-mark" aria-hidden="true">
              ?
            </span>
            <strong>No advisor yet</strong>
            <p className="muted">No advisor assigned yet. Your coordinator will assign one.</p>
          </section>
        ))}
    </div>
  );
}
