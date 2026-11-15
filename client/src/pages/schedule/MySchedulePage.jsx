// Reqs 31, 49: the student's own weekly schedule for a term, with its group, status and days off.
// A processed schedule can be downloaded as a PDF; any schedule can be printed (the print
// stylesheet in schedule.css leaves only the schedule on the page).
// An advising student's draft stays hidden until it is Ready for Student Review: the server
// answers 403/404 and the page says the schedule is not available yet.
// A processed schedule can also be synced to Google Calendar (OAuth): the first time, the student
// is sent to Google's consent page and comes back here with ?calendar=synced|error.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { Button, Spinner, useToast } from '../../components/ui';
import { TermPicker } from '../../components/schedule/TermPicker.jsx';
import { ScheduleView } from './ScheduleView.jsx';
import './schedule.css';

const CALENDAR_PARAMS = ['calendar', 'events', 'reason'];
const syncedMessage = (count) =>
  `${count} weekly ${count === 1 ? 'class' : 'classes'} added to the "GUC Schedule" calendar in your Google Calendar`;

export function MySchedulePage() {
  const [query, , clearQuery] = useQueryState();
  const { termId } = query;
  const toast = useToast();
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [calendar, setCalendar] = useState(null); // { connected, lastSyncedAt }
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncError, setSyncError] = useState('');
  const requestId = useRef(0);
  const handledReturn = useRef('');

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

  // Is Google Calendar connected? Only asked for a schedule that can be synced
  const canSync = schedule?.status === 'Processed';
  const scheduleTermId = schedule?.termId;
  useEffect(() => {
    if (!canSync) return;
    let current = true;
    api
      .get('/calendar/google/status', { termId: scheduleTermId })
      .then((data) => current && setCalendar(data.calendar))
      .catch(() => current && setCalendar(null)); // the button still works without it
    return () => {
      current = false;
    };
  }, [canSync, scheduleTermId]);

  // Back from Google's consent page: say how it went once, then tidy the URL
  useEffect(() => {
    const outcome = query.calendar;
    if (!outcome) return;
    const key = `${outcome}|${query.events}|${query.reason}`;
    if (handledReturn.current === key) return;
    handledReturn.current = key;
    if (outcome === 'synced') {
      toast.success(syncedMessage(Number(query.events) || 0));
      setCalendar((value) => ({ ...value, connected: true, lastSyncedAt: new Date().toISOString() }));
    } else {
      setSyncError(query.reason || 'Google Calendar sync failed. Please try again');
    }
    clearQuery(CALENDAR_PARAMS);
  }, [query.calendar, query.events, query.reason, toast, clearQuery]);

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

  // Leaves for Google's consent page; Google sends the browser back to this page
  async function connectGoogle() {
    const { authUrl } = await api.post('/calendar/google/connect', { termId: schedule.termId });
    window.location.assign(authUrl);
  }

  async function handleGoogleSync() {
    setSyncing(true);
    setSyncError('');
    try {
      if (!calendar?.connected) {
        await connectGoogle();
        return; // the page is leaving; keep the button busy
      }
      const { sync } = await api.post('/calendar/google/sync', { termId: schedule.termId });
      setCalendar((value) => ({ ...value, connected: true, lastSyncedAt: sync.syncedAt }));
      toast.success(syncedMessage(sync.eventsCreated));
      setSyncing(false);
    } catch (err) {
      // the stored Google access was revoked: ask Google again
      if (err.status === 409 && calendar?.connected) {
        const status = await api.get('/calendar/google/status').catch(() => null);
        if (status && !status.calendar.connected) {
          try {
            await connectGoogle();
            return;
          } catch (connectErr) {
            err = connectErr;
          }
        }
      }
      setSyncError(err.message);
      setSyncing(false);
    }
  }

  async function handleGoogleDisconnect() {
    setDisconnecting(true);
    setSyncError('');
    try {
      await api.del('/calendar/google');
      setCalendar((value) => ({ ...value, connected: false, lastSyncedAt: null }));
      toast.info('Google Calendar disconnected. The events already added stay in your calendar');
    } catch (err) {
      setSyncError(err.message);
    } finally {
      setDisconnecting(false);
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
            {canSync && (
              <Button onClick={handleDownload} loading={downloading} testId="schedule-download">
                Download PDF
              </Button>
            )}
            {canSync && (
              <Button
                variant="secondary"
                onClick={handleGoogleSync}
                loading={syncing}
                testId="schedule-google-sync"
                title="Add your classes as weekly events in Google Calendar"
              >
                Sync with Google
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
      {syncError && (
        <p role="alert" className="notice notice-danger no-print" data-testid="schedule-google-error">
          {syncError}
        </p>
      )}
      {canSync && calendar?.connected && (
        <p className="schedule-calendar-status no-print" data-testid="schedule-google-status">
          Google Calendar connected
          {calendar.lastSyncedAt && <> · last synced {new Date(calendar.lastSyncedAt).toLocaleString()}</>}
          {' · '}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleGoogleDisconnect}
            loading={disconnecting}
            testId="schedule-google-disconnect"
          >
            Disconnect
          </Button>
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
