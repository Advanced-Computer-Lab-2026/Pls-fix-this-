// Reqs 31, 40-42, 49: the student's weekly schedule. Processed schedules can be downloaded as a PDF.
// An advising student whose schedule is Ready for Student Review can ask to change one slot (req 40),
// and follows those requests in the second tab (reqs 41-42).
import { useState } from 'react';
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

export function MySchedulePage() {
  const { isAdvisingStudent } = useSession();
  const toast = useToast();
  const [query, setQuery] = useQueryState();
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
              <Button variant="primary" icon="download" onClick={download} loading={downloading} disabled={schedule.status !== 'Processed'}>
                Download PDF
              </Button>
            </>
          )
        }
      />
      <div className="stack">
        {error && error.status !== 404 && <Notice tone="danger">{error.message}</Notice>}
        {actionError && <Notice tone="danger">{actionError}</Notice>}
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
      <Field label="Preference" optional hint={`${note.length}/${NOTE_MAX}. For example: any tutorial on Tuesday.`}>
        <TextArea value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} rows={3} />
      </Field>
      {slotId && (
        <p className="text-footnote text-secondary">
          <Badge tone="accent">Note</Badge> You can’t change the slot yourself; your advisor picks the replacement.
        </p>
      )}
    </Dialog>
  );
}
