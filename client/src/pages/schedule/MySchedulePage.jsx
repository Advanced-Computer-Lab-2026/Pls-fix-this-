// Reqs 31, 49: the student's own weekly schedule for a term, with its group, status and days off.
// A processed schedule can be downloaded as a PDF; any schedule can be printed (the print
// stylesheet in schedule.css leaves only the schedule on the page).
// An advising student's draft stays hidden until it is Ready for Student Review: the server
// answers 403/404 and the page says the schedule is not available yet.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, Spinner } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { ScheduleView } from './ScheduleView.jsx';
import './schedule.css';

export function MySchedulePage() {
  const [query] = useQueryState();
  const { termId } = query;
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    if (!termId) return; // the term picker puts its default into the URL first
    const id = ++requestId.current;
    setLoading(true);
    setSchedule(null);
    setUnavailable(false);
    setError('');
    setDownloadError('');
    api
      .get('/schedules/me', { termId })
      .then((data) => id === requestId.current && setSchedule(data.schedule))
      .catch((err) => {
        if (id !== requestId.current) return;
        // no schedule in this term, or one the student may not see yet
        if (err.status === 403 || err.status === 404) setUnavailable(true);
        else setError(err.message);
      })
      .finally(() => id === requestId.current && setLoading(false));
  }, [termId]);

  async function handleDownload() {
    setDownloading(true);
    setDownloadError('');
    try {
      await api.download('/schedules/me/pdf', 'schedule.pdf', { termId });
    } catch (err) {
      setDownloadError(err.message); // 409: not processed yet
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="page schedule-page" data-testid="schedule-page">
      <header className="page-header">
        <div>
          <h1>My schedule</h1>
          <p>Your classes for the week, with their rooms.</p>
        </div>
        {schedule && (
          <div className="row no-print">
            {schedule.status === 'Processed' && (
              <Button onClick={handleDownload} loading={downloading} testId="schedule-download">
                Download PDF
              </Button>
            )}
            {/* Req 40: an advising student may ask for slot changes while the schedule is under review */}
            {schedule.studentType === 'advising' && schedule.status === 'Ready for Student Review' && (
              <Link to="/schedule/change-requests" className="btn btn-secondary btn-md" data-testid="schedule-request-change">
                Request a slot change
              </Link>
            )}
            <Button variant="secondary" onClick={() => window.print()} testId="schedule-print">
              Print
            </Button>
          </div>
        )}
      </header>

      <div className="schedule-tools no-print">
        <TermPicker testId="schedule-term" />
      </div>

      {error && (
        <p role="alert" className="notice notice-danger" data-testid="schedule-error">
          {error}
        </p>
      )}
      {downloadError && (
        <p role="alert" className="notice notice-danger no-print" data-testid="schedule-download-error">
          {downloadError}
        </p>
      )}

      {termId && loading && <Spinner />}

      {unavailable && (
        <p className="panel empty-state" data-testid="schedule-unavailable">
          Your schedule is not available yet.
        </p>
      )}

      {schedule && (
        <section className="panel schedule-print">
          <ScheduleView schedule={schedule} />
        </section>
      )}
    </div>
  );
}
