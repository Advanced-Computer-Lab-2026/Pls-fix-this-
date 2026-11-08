// Reqs 31, 49: the student's own weekly schedule for a term, with its group, status and days off.
// A processed schedule can be downloaded as a PDF; any schedule can be printed (the print
// stylesheet in schedule.css leaves only the schedule on the page).
// An advising student's draft stays hidden until it is Ready for Student Review: the server
// answers 403/404 and the page says the schedule is not available yet.
// The group, status and days off sit as pills under the title; the week is the portal-style grid
// with today's row tinted and the class happening now ringed.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, Spinner, StatusBadge } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { DAYS, WeeklySchedule, nowInWeek } from '../../components/schedule/WeeklySchedule.jsx';
import './schedule.css';

const dayLabel = (key) => DAYS.find((day) => day.key === key)?.label ?? key;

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
        <div className="stack-tight">
          <p className="page-eyebrow">Your week</p>
          <h1>My schedule</h1>
          <p>Your classes for the week, with their rooms.</p>
          {schedule && (
            <ul className="schedule-pills" aria-label="About this schedule">
              <li className="schedule-pill is-dark" data-testid="schedule-group">
                Group <span className="tabular">{schedule.group ?? '—'}</span>
              </li>
              <li data-testid="schedule-status">
                <StatusBadge status={schedule.status} />
              </li>
              <li className="schedule-pill" data-testid="schedule-daysOff">
                Days off: {schedule.daysOff.length ? schedule.daysOff.map(dayLabel).join(', ') : 'None'}
              </li>
              <li className="schedule-pill" data-testid="schedule-meetings">
                <span className="tabular">{schedule.slots.length}</span> classes a week
              </li>
            </ul>
          )}
        </div>
        <div className="schedule-header-tools no-print">
          <div className="schedule-tools">
            <TermPicker testId="schedule-term" />
          </div>
          {schedule && (
            <div className="row">
              {schedule.status === 'Processed' && (
                <Button onClick={handleDownload} loading={downloading} testId="schedule-download">
                  Download PDF
                </Button>
              )}
              <Button variant="secondary" onClick={() => window.print()} testId="schedule-print">
                Print
              </Button>
            </div>
          )}
        </div>
      </header>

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
        <section className="schedule-print">
          <WeeklySchedule slots={schedule.slots} variant="portal" now={nowInWeek()} testId="schedule-week" />
          <ul className="schedule-legend no-print" aria-label="Legend">
            <li>
              <span className="schedule-key is-lecture" aria-hidden="true" />
              Lecture
            </li>
            <li>
              <span className="schedule-key is-tutorial" aria-hidden="true" />
              Tutorial
            </li>
            <li>
              <span className="schedule-key is-lab" aria-hidden="true" />
              Lab
            </li>
            <li className="muted">Hover a class to see its instructor. The class happening now has a mint ring.</li>
          </ul>
        </section>
      )}
    </div>
  );
}
