// Reqs 31, 40-42, 49: the student's weekly schedule. Processed schedules can be downloaded as a PDF.
// An advising student whose schedule is Ready for Student Review can ask to change one slot (req 40),
// and follows those requests in the second tab (reqs 41-42).
// Any schedule can be printed (the print stylesheet in schedule.css leaves only the schedule).
// A processed schedule can also be synced to Google Calendar (OAuth): the first time, the student
// is sent to Google's consent page and comes back here with ?calendar=synced|error.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, DataTable, Dialog, EmptyState, Field, Notice, Panel, Select, Skeleton, StatusBadge, Tabs, TextArea, useToast,
} from '../../components/ui';
import { slotText } from './scheduleFormat.js';
import './schedule.css';

const NOTE_MAX = 500;

const CALENDAR_PARAMS = ['calendar', 'events', 'reason'];
const syncedMessage = (count) =>
  `${count} weekly ${count === 1 ? 'class' : 'classes'} added to the "GUC Schedule" calendar in your Google Calendar`;

export function MySchedulePage() {
  const { isAdvisingStudent } = useSession();
  const toast = useToast();
  const [query, setQuery, clearQuery] = useQueryState();
  const tab = query.tab ?? 'week';
  const { data: schedule, error, reload: reloadSchedule } = useLoad(() => api.get('/schedules/me').then((d) => d.schedule), []);
  const { data: requests, reload: reloadRequests } = useLoad(
    () => (isAdvisingStudent ? api.get('/slot-change-requests/me').then((d) => d.requests) : null),
    [isAdvisingStudent]
  );
  const [asking, setAsking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [withdrawing, setWithdrawing] = useState('');
  const [actionError, setActionError] = useState('');

  const reviewing = schedule?.status === 'Ready for Student Review';
  const canAsk = isAdvisingStudent && reviewing;
  const pending = (requests ?? []).filter((r) => r.status === 'Pending');

  // Google Calendar sync (Team 4): only a processed schedule can be synced
  const [calendar, setCalendar] = useState(null); // { connected, lastSyncedAt }
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const handledReturn = useRef('');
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
      setActionError(query.reason || 'Google Calendar sync failed. Please try again');
    }
    clearQuery(CALENDAR_PARAMS);
  }, [query.calendar, query.events, query.reason, toast, clearQuery]);

  // Leaves for Google's consent page; Google sends the browser back to this page
  async function connectGoogle() {
    const { authUrl } = await api.post('/calendar/google/connect', { termId: schedule.termId });
    window.location.assign(authUrl);
  }

  async function googleSync() {
    setSyncing(true);
    setActionError('');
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
      setActionError(err.message);
      setSyncing(false);
    }
  }

  async function googleDisconnect() {
    setDisconnecting(true);
    setActionError('');
    try {
      await api.del('/calendar/google');
      setCalendar((value) => ({ ...value, connected: false, lastSyncedAt: null }));
      toast.info('Google Calendar disconnected. The events already added stay in your calendar');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDisconnecting(false);
    }
  }

  async function download() {
    setDownloading(true);
    setActionError('');
    try {
      await api.download('/schedules/me/pdf', 'schedule.pdf');
    } catch (e) {
      setActionError(e.message);
    } finally {
      setDownloading(false);
    }
  }

  async function withdraw(r) {
    setWithdrawing(r.requestId);
    setActionError('');
    try {
      await api.patch(`/slot-change-requests/${r.requestId}/withdraw`);
      toast.success('Request withdrawn');
      reloadRequests();
    } catch (e) {
      setActionError(e.message);
    } finally {
      setWithdrawing('');
    }
  }

  // 404: no schedule yet, or an advising draft the student can't see yet
  if (error?.status === 404) {
    return (
      <>
        <PageHeader title="My schedule" />
        <Panel>
          <EmptyState icon="terms" title="Your schedule isn’t ready yet">
            {isAdvisingStudent
              ? 'Your advisor is building it. You’ll get a notification when it’s ready for you to review.'
              : 'You’ll see it here once you’re assigned to a group.'}
          </EmptyState>
        </Panel>
      </>
    );
  }

  const requestColumns = [
    { key: 'course', header: 'Course', render: (r) => (r.course ? <strong className="tabular">{r.course.code}</strong> : '—') },
    { key: 'slot', header: 'Slot', render: (r) => slotText(r.currentSlot) },
    { key: 'note', header: 'Your note', render: (r) => r.preferenceNote || <span className="text-secondary">—</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'response',
      header: 'Response',
      render: (r) =>
        r.response ? (
          <span className="cell-two">
            <span>{r.response.note || (r.response.approvedSlot ? `New slot: ${slotText(r.response.approvedSlot)}` : '—')}</span>
            <span>
              {r.response.respondedBy?.name} · {formatDateTime(r.response.respondedAt)}
            </span>
          </span>
        ) : (
          <span className="text-secondary">Waiting</span>
        ),
    },
    { key: 'createdAt', header: 'Sent', render: (r) => <span className="nowrap">{formatDateTime(r.createdAt)}</span> },
    {
      key: 'actions',
      header: <span className="visually-hidden">Actions</span>,
      align: 'end',
      render: (r) =>
        r.status === 'Pending' && (
          <Button size="sm" variant="plain" loading={withdrawing === r.requestId} onClick={() => withdraw(r)}>
            Withdraw
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="My schedule"
        subtitle={schedule && (schedule.group ? `Group ${schedule.group}` : `${new Set(schedule.slots.map((s) => s.courseCode)).size} courses`)}
        actions={
          schedule && (
            <>
              <StatusBadge status={schedule.status} />
              {canAsk && (
                <Button icon="swap" onClick={() => setAsking(true)}>
                  Ask to change a slot
                </Button>
              )}
              {canSync && (
                <Button
                  onClick={googleSync}
                  loading={syncing}
                  data-testid="schedule-google-sync"
                  title="Add your classes as weekly events in Google Calendar"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                    <span>Sync with</span>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 19,
                        height: 19,
                        borderRadius: 3.5,
                        background: '#1a73e8',
                        position: 'relative',
                        overflow: 'hidden',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                        verticalAlign: 'middle',
                      }}
                      aria-hidden="true"
                    >
                      {/* Dark blue top header bar */}
                      <span style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4.5, background: '#1557b0' }} />
                      {/* Classic 31 date */}
                      <span
                        style={{
                          color: '#ffffff',
                          fontSize: '9.5px',
                          fontWeight: '800',
                          fontFamily: 'Roboto, system-ui, -apple-system, sans-serif',
                          lineHeight: 1,
                          marginTop: 3.5,
                          letterSpacing: '-0.5px',
                        }}
                      >
                        31
                      </span>
                    </span>
                  </span>
                </Button>
              )}
              <Button onClick={() => window.print()} data-testid="schedule-print">
                Print
              </Button>
              <Button variant="primary" icon="download" onClick={download} loading={downloading} disabled={schedule.status !== 'Processed'}>
                Download PDF
              </Button>
            </>
          )
        }
      />
      <div className="stack schedule-page">
        {error && error.status !== 404 && <Notice tone="danger">{error.message}</Notice>}
        {actionError && <Notice tone="danger">{actionError}</Notice>}
        {canSync && calendar?.connected && (
          <p className="schedule-calendar-status text-footnote text-secondary no-print" data-testid="schedule-google-status">
            Google Calendar connected
            {calendar.lastSyncedAt && <> · last synced {formatDateTime(calendar.lastSyncedAt)}</>}
            {' · '}
            <Button size="sm" variant="plain" onClick={googleDisconnect} loading={disconnecting} data-testid="schedule-google-disconnect">
              Disconnect
            </Button>
          </p>
        )}
        {reviewing && isAdvisingStudent && (
          <Notice tone="info" title="Your schedule is ready for you to review">
            If a lecture, tutorial or lab doesn’t work for you, ask to change it before the advising deadline. Your advisor answers each request.
          </Notice>
        )}

        <Panel padded={false}>
          {isAdvisingStudent && (
            <div className="schedule-tabs">
              <Tabs
                value={tab}
                onChange={(t) => setQuery({ tab: t === 'week' ? '' : t })}
                tabs={[
                  { id: 'week', label: 'Week' },
                  { id: 'requests', label: 'Change requests', count: pending.length || undefined },
                ]}
              />
            </div>
          )}
          {tab === 'requests' && isAdvisingStudent ? (
            <DataTable
              label="My slot-change requests"
              columns={requestColumns}
              rows={requests ?? []}
              rowKey={(r) => r.requestId}
              loading={!requests}
              empty={{
                icon: 'swap',
                title: 'No change requests',
                text: canAsk ? 'Ask to change a slot from the button above.' : 'You can ask once your schedule is ready for review.',
              }}
            />
          ) : (
            <div className="panel-body">
              {schedule ? <WeeklySchedule slots={schedule.slots} /> : <Skeleton width="100%" height="18rem" radius="var(--radius-md)" />}
              {schedule && schedule.daysOff?.length > 0 && (
                <p className="text-footnote text-secondary mt-4">Days off: {schedule.daysOff.join(', ')}</p>
              )}
            </div>
          )}
        </Panel>
      </div>

      {asking && schedule && (
        <AskChangeDialog
          slots={schedule.slots}
          pendingSlotIds={pending.map((r) => String(r.currentSlot?.slotId))}
          onClose={() => setAsking(false)}
          onSent={() => {
            setAsking(false);
            toast.success('Request sent to your advisor');
            reloadRequests();
            reloadSchedule();
            setQuery({ tab: 'requests' });
          }}
        />
      )}
    </>
  );
}

// Req 40: pick one slot of the schedule, add an optional preference note
function AskChangeDialog({ slots, pendingSlotIds, onClose, onSent }) {
  const [slotId, setSlotId] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const choices = [...slots].sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.type.localeCompare(b.type));

  async function send() {
    setSending(true);
    setError('');
    try {
      await api.post('/slot-change-requests', { slotId, preferenceNote: note.trim() });
      onSent();
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open
      title="Ask to change a slot"
      description="Your advisor sees the request and the alternatives, and answers it."
      onClose={onClose}
      submitLabel="Send request"
      onSubmit={send}
      submitting={sending}
      submitDisabled={!slotId}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <Field label="Slot to change">
        <Select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
          <option value="">Choose a slot…</option>
          {choices.map((s) => (
            <option key={s.slotId} value={s.slotId} disabled={pendingSlotIds.includes(String(s.slotId))}>
              {s.courseCode} · {slotText(s)}
              {pendingSlotIds.includes(String(s.slotId)) ? ' (already requested)' : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Preference" optional hint={`${note.length}/${NOTE_MAX}`}>
        <TextArea
          value={note}
          maxLength={NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="For example: any tutorial on Tuesday"
        />
      </Field>
      {slotId && (
        <p className="text-footnote text-secondary">
          <Badge tone="accent">Note</Badge> You can’t change the slot yourself; your advisor picks the replacement.
        </p>
      )}
    </Dialog>
  );
}
