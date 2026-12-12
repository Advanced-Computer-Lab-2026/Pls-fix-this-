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
import { DAYS, PERIODS, WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import {
  Badge, Button, DataTable, Dialog, EmptyState, Field, Icon, Notice, Panel, Skeleton, StatusBadge, Tabs, TextArea, useToast,
} from '../../components/ui';
import { QRCodeSVG } from 'qrcode.react';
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
  const [appleSyncing, setAppleSyncing] = useState(false);
  const [syncMenuOpen, setSyncMenuOpen] = useState(false);
  const syncMenuRef = useRef(null);
  const [appleQrOpen, setAppleQrOpen] = useState(false);
  const [appleSyncData, setAppleSyncData] = useState(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const handledReturn = useRef('');
  const canSync = schedule?.status === 'Processed';
  const scheduleTermId = schedule?.termId;

  // Close dropdown on outside click
  useEffect(() => {
    if (!syncMenuOpen) return;
    function handleOutsideClick(e) {
      if (syncMenuRef.current && !syncMenuRef.current.contains(e.target)) {
        setSyncMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [syncMenuOpen]);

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

  // Asks Google again, for the read access the assistant needs (the page leaves for Google)
  async function googleReconnect() {
    setSyncing(true);
    setActionError('');
    try {
      await connectGoogle();
    } catch (err) {
      setActionError(err.message);
      setSyncing(false);
    }
  }

  async function googleSync() {
    setSyncMenuOpen(false);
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

  async function appleSync() {
    setSyncMenuOpen(false);
    setAppleSyncing(true);
    setActionError('');
    try {
      const res = await api.post('/calendar/apple/sync', { termId: schedule.termId });
      const calendarUrl = res.sync?.webcalUrl || res.sync?.feedUrl;
      const isApple = /iPad|iPhone|iPod|Macintosh|Mac OS X/.test(navigator.userAgent) ||
        (navigator.userAgent.includes('Mac') && 'ontouchend' in document);

      if (isApple && calendarUrl) {
        window.location.assign(calendarUrl);
      } else {
        setAppleSyncData(res.sync);
        setAppleQrOpen(true);
      }
    } catch (err) {
      setActionError(err.message || 'Failed to generate Apple Calendar sync');
    } finally {
      setAppleSyncing(false);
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
            {/* req 41: the approved replacement slot, and the note when there is one */}
            {r.response.approvedSlot && <strong>New slot: {slotText(r.response.approvedSlot)}</strong>}
            {r.response.note && <span>{r.response.note}</span>}
            {!r.response.approvedSlot && !r.response.note && <span>—</span>}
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
              {canAsk && !asking && (
                <Button
                  icon="swap"
                  onClick={() => {
                    setAsking(true);
                    setQuery({ tab: '' }); // the request is made in the week
                  }}
                >
                   Slot Change Request
                </Button>
              )}
              {canSync && (
                <Button
                  onClick={googleSync}
                  loading={syncing}
                  data-testid="schedule-google-sync"
                  title="Add your classes as weekly events in Google Calendar"
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span>Sync with</span>
                    {/* Classic Google Calendar Logo */}
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: 18,
                        height: 18,
                        borderRadius: 3.5,
                        background: '#1a73e8',
                        position: 'relative',
                        overflow: 'hidden',
                        boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
                        flexShrink: 0,
                      }}
                      aria-hidden="true"
                    >
                      <span style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4.5, background: '#1557b0' }} />
                      <span
                        style={{
                          color: '#ffffff',
                          fontSize: '9px',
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
            {/* Connected before the assistant could read calendars: Google must be asked again */}
            {calendar.canRead === false && (
              <>
                {' · '}
                <Button size="sm" variant="plain" onClick={googleReconnect} loading={syncing} data-testid="schedule-google-reconnect">
                  Reconnect so the assistant can read your calendar
                </Button>
              </>
            )}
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
              {!schedule ? (
                <Skeleton width="100%" height="18rem" radius="var(--radius-md)" />
              ) : asking && canAsk ? (
                <AskChangeInWeek
                  slots={schedule.slots}
                  pendingSlotIds={pending.map((r) => String(r.currentSlot?.slotId))}
                  onCancel={() => setAsking(false)}
                  onSent={() => {
                    setAsking(false);
                    toast.success('Request sent to your advisor');
                    reloadRequests();
                    reloadSchedule();
                    setQuery({ tab: 'requests' });
                  }}
                />
              ) : (
                <WeeklySchedule slots={schedule.slots} />
              )}
              {schedule && schedule.daysOff?.length > 0 && (
                <p className="text-footnote text-secondary mt-4">Days off: {schedule.daysOff.join(', ')}</p>
              )}
            </div>
          )}
        </Panel>
      </div>

      {appleQrOpen && appleSyncData && (
        <AppleQrDialog
          data={appleSyncData}
          onClose={() => setAppleQrOpen(false)}
        />
      )}
    </>
  );
}

// Req 40, in the week (the same way an offering's slots are edited): click the class to change, then
// optionally click the free times that would suit better ("Prefer here"), add a note and send.
// The student never moves the slot; the preferred times go to the advisor inside the preference note.
const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const timeKey = (t) => `${t.day}|${t.startTime}`;
const timeText = (t) => {
  const p = PERIODS.find((x) => x.startTime === t.startTime);
  const day = DAYS.find((d) => d.key === t.day)?.label ?? t.day;
  return `${day} ${ORDINALS[(p?.number ?? 1) - 1]} (${t.startTime}–${t.endTime})`;
};

function AskChangeInWeek({ slots, pendingSlotIds, onCancel, onSent }) {
  const [slotId, setSlotId] = useState('');
  const [preferred, setPreferred] = useState([]); // [{ day, startTime, endTime }]
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const chosen = slots.find((s) => String(s.slotId) === String(slotId));

  // every period of the week without one of my classes, once a class is chosen
  const busy = new Set(slots.map(timeKey));
  const picked = new Set(preferred.map(timeKey));
  const freeTimes = chosen
    ? DAYS.flatMap((d) =>
        PERIODS.map((p) => ({ day: d.key, startTime: p.startTime, endTime: p.endTime }))
      )
        .filter((t) => !busy.has(timeKey(t)))
        .map((t) => (picked.has(timeKey(t)) ? { ...t, chosen: true, label: 'Preferred' } : { ...t, chosen: false }))
    : [];

  // what the advisor reads: the preferred times first, then the student's own words
  const prefix = preferred.length ? `Preferred times: ${preferred.map(timeText).join(', ')}.` : '';
  const noteRoom = NOTE_MAX - (prefix ? prefix.length + 1 : 0);
  const preferenceNote = [prefix, note.trim()].filter(Boolean).join(' ');

  function chooseSlot(slot) {
    setError('');
    if (pendingSlotIds.includes(String(slot.slotId))) {
      setError(`You already asked to change ${slot.courseCode} ${slot.type} ${slot.groupNumber}. Wait for the answer, or withdraw it under Change requests.`);
      return;
    }
    const same = String(slot.slotId) === String(slotId);
    setSlotId(same ? '' : slot.slotId);
    setPreferred([]);
  }

  function togglePreferred(time) {
    const key = timeKey(time);
    setPreferred((list) =>
      list.some((t) => timeKey(t) === key)
        ? list.filter((t) => timeKey(t) !== key)
        : [...list, { day: time.day, startTime: time.startTime, endTime: time.endTime }]
    );
  }

  async function send() {
    setSending(true);
    setError('');
    try {
      await api.post('/slot-change-requests', { slotId, preferenceNote });
      onSent();
    } catch (e) {
      setError(e.message); // e.g. 403 after the advising deadline, 409 already pending
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="stack-sm ask-change">
      <div className="ask-change-bar">
        <span className="text-footnote text-secondary">
          {chosen
            ? `Changing ${chosen.courseCode} ${chosen.type} ${chosen.groupNumber}. Click ✓ cells for times that suit you better (optional).`
            : 'Click the class you want to change.'}
        </span>
        <Button size="sm" variant="plain" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <WeeklySchedule
        slots={slots}
        onSlotClick={chooseSlot}
        selected={(s) => String(s.slotId) === String(slotId)}
        freeTimes={freeTimes}
        onFreeClick={togglePreferred}
        freeLabel="Prefer here"
        freeMark=""
      />
      {chosen && (
        <div className="ask-change-editor">
          <div className="ask-change-head">
            <h3 className="text-title3">
              {chosen.courseCode} {chosen.type} {chosen.groupNumber}
            </h3>
            <span className="text-footnote text-secondary">{slotText(chosen)}</span>
          </div>
          <p className="text-callout">
            <span className="text-secondary">Preferred times: </span>
            {preferred.length ? preferred.map(timeText).join(', ') : <span className="text-secondary">none picked (optional)</span>}
          </p>
          <Field label="Note" optional hint={`${note.length}/${Math.max(noteRoom, 0)}`}>
            <TextArea
              value={note}
              maxLength={Math.max(noteRoom, 0)}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder="For example: a group with my friends, or any tutorial on Tuesday"
            />
          </Field>
          <p className="text-footnote text-secondary">
            <Badge tone="accent">Note</Badge> You can’t change the slot yourself; your advisor sees the alternatives and picks the
            replacement.
          </p>
          <div className="ask-change-actions">
            <Button onClick={() => chooseSlot(chosen)}>Choose another class</Button>
            <Button variant="primary" onClick={send} loading={sending} disabled={preferenceNote.length > NOTE_MAX}>
              Send request
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}


function AppleQrDialog({ data, onClose }) {
  // Use webcal url if available, otherwise feedUrl
  const calendarUrl = data?.webcalUrl || data?.feedUrl || '';

  return (
    <Dialog
      open
      title="Sync with Apple Calendar"
      description="Scan this QR code with your iPhone camera to instantly add your classes to Apple Calendar."
      onClose={onClose}
      submitLabel="Done"
      onSubmit={onClose}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.25rem', padding: '0.5rem 0' }}>
        {/* QR Code Container */}
        <div
          style={{
            background: '#ffffff',
            padding: '1rem',
            borderRadius: '12px',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
            border: '1px solid var(--color-separator, #e5e7eb)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {calendarUrl ? (
            <QRCodeSVG
              value={calendarUrl}
              size={210}
              level="M"
              includeMargin={false}
            />
          ) : (
            <Skeleton width="210px" height="210px" radius="8px" />
          )}
        </div>

        {/* Step-by-step instructions */}
        <div style={{ width: '100%', background: 'var(--color-surface-sunken)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--color-separator, #e2e8f0)' }}>
          <ol style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.875rem', lineHeight: 1.6, color: 'var(--color-text-secondary)' }}>
            <li>Open the <strong>Camera app</strong> on your iPhone.</li>
            <li>Point your camera at the QR code above.</li>
            <li>Tap the yellow <strong>"Open in Calendar"</strong> or <strong>"Subscribe"</strong> banner that appears on your screen.</li>
            <li>Tap <strong>Subscribe</strong> and select <strong>iCloud</strong> to keep it synced on all your Apple devices.</li>
          </ol>
        </div>
      </div>
    </Dialog>
  );
}
