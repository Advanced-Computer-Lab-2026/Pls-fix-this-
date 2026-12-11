// Study rooms, administrator: the bookings of a range of days (the next 7 by default) or every past
// booking; clicking one shows its students (ID, email). A booking can be cancelled with a reason. And the rooms of
// buildings C and D, where a room is marked as a staff room (never bookable) or made bookable again.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, ConfirmDialog, DataTable, Field, Icon, Input, Notice, Pagination, Panel, Select, Tabs, TextArea, useToast } from '../../components/ui';
import { formatDateTime } from '../../lib/format.js';
import { BOOKING_STATUS, formatDay, shownStatus, timeRange } from './roomFormat.js';
import './rooms.css';

const PARTS = ['C2', 'C5', 'C7', 'D3', 'D4'];
const todayInCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
// "2026-12-07" plus 6 -> "2026-12-13"
const addDays = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
// Quick choices: upcoming ranges starting today, or every past booking
const RANGES = [
  { id: 'today', label: 'Today', days: 0 },
  { id: 'week', label: 'Next 7 days', days: 6 },
  { id: 'past', label: 'Past bookings' },
];

export function RoomsAdminPage() {
  const [query, setQuery] = useQueryState({ view: 'bookings' });
  return (
    <>
      <PageHeader title="Study rooms" subtitle="Rooms of buildings C and D that students book between classes." />
      <Tabs
        tabs={[{ id: 'bookings', label: 'Bookings' }, { id: 'rooms', label: 'Rooms' }]}
        value={query.view}
        onChange={(view) => setQuery({ view })}
      />
      {query.view === 'rooms' ? <RoomsTab query={query} setQuery={setQuery} /> : <BookingsTab query={query} setQuery={setQuery} />}
    </>
  );
}

function BookingsTab({ query, setQuery }) {
  const toast = useToast();
  const today = todayInCairo();
  const past = query.range === 'past';
  const page = Number(query.page) || 1;
  const from = query.from || today;
  const to = query.to || addDays(from, 6);
  const backwards = !past && to < from;
  const { data, error, loading, reload } = useLoad(
    () => {
      if (backwards) return null;
      return past ? api.get('/room-bookings', { scope: 'past', page, limit: 20 }) : api.get('/room-bookings', { from, to });
    },
    [past, page, from, to, backwards]
  );
  const rows = data?.data ?? [];
  const pagination = data?.pagination;
  const activeRange = past ? 'past' : RANGES.find((r) => r.days !== undefined && from === today && to === addDays(today, r.days))?.id ?? '';
  const [expanded, setExpanded] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);

  function chooseRange(id) {
    setExpanded(null);
    if (id === 'past') setQuery({ range: 'past', from: '', to: '', page: '' });
    else setQuery({ range: '', page: '', from: today, to: addDays(today, RANGES.find((r) => r.id === id).days) });
  }

  async function cancel() {
    setWorking(true);
    try {
      await api.patch(`/room-bookings/${cancelling.id}/cancel`, { reason });
      toast.success(`The booking of ${cancelling.room} was cancelled and its students were emailed.`);
      setCancelling(null);
      setReason('');
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  const columns = [
    { key: 'expand', header: '', width: '2rem', render: (b) => <Icon name="chevron-right" size={16} className={`booking-row-chevron${expanded === b.id ? ' is-open' : ''}`} /> },
    { key: 'date', header: 'Day', render: (b) => <span className="cell-two"><strong>{b.day}</strong><span className="text-secondary">{formatDay(b.date)}</span></span> },
    { key: 'period', header: 'Slot', render: (b) => <span className="cell-two"><strong>Slot {b.period}</strong><span className="text-secondary">{timeRange(b.startTime, b.endTime)}</span></span> },
    { key: 'room', header: 'Room', render: (b) => <strong>{b.room}</strong> },
    { key: 'organizer', header: 'Booked by', render: (b) => <span className="cell-two"><span>{b.organizer.fullName}</span><span className="text-secondary">{b.organizer.studentId}</span></span> },
    { key: 'members', header: 'Group', render: (b) => `${b.members.length} student${b.members.length === 1 ? '' : 's'}` },
    { key: 'status', header: 'Status', render: (b) => { const st = BOOKING_STATUS[shownStatus(b)]; return <Badge tone={st.tone}>{st.label}</Badge>; } },
    {
      key: 'submitted', header: 'Booked / cancelled on',
      render: (b) => (
        <span className="cell-two">
          <span>{formatDateTime(b.createdAt)}</span>
          {b.status === 'Cancelled' && b.cancelledAt && <span className="text-secondary">Cancelled {formatDateTime(b.cancelledAt)}</span>}
        </span>
      ),
    },
    {
      key: 'actions', header: '', action: true,
      render: (b) => shownStatus(b) === 'Booked' && (
        <Button size="sm" variant="destructive" onClick={(e) => { e.stopPropagation(); setCancelling(b); }}>Cancel</Button>
      ),
    },
  ];

  const title = past
    ? 'Past bookings'
    : from === to ? `Bookings on ${formatDay(from, true)}` : `Bookings from ${formatDay(from, true)} to ${formatDay(to, true)}`;
  const count = pagination ? pagination.total : rows.length;

  return (
    <Panel
      title={title}
      description={data ? `${count} booking${count === 1 ? '' : 's'}${past ? ', newest first' : ''}. Click a booking to see its students.` : undefined}
    >
      <div className="room-range">
        <Tabs variant="segmented" label="Range" value={activeRange} onChange={chooseRange} tabs={RANGES.map(({ id, label }) => ({ id, label }))} />
        {!past && (
          <>
            <Field label="From">
              <Input type="date" value={from} onChange={(e) => e.target.value && setQuery({ from: e.target.value, to: to < e.target.value ? e.target.value : to })} />
            </Field>
            <Field label="To">
              <Input type="date" value={to} min={from} onChange={(e) => e.target.value && setQuery({ to: e.target.value })} />
            </Field>
          </>
        )}
      </div>
      {backwards && <Notice tone="warning">The end of the range is before its start.</Notice>}
      {error && <Notice tone="danger">{error.message}</Notice>}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(b) => b.id}
        loading={loading && !data}
        onRowClick={(b) => setExpanded((id) => (id === b.id ? null : b.id))}
        expandedKey={expanded}
        renderExpanded={(b) => <BookingDetails booking={b} />}
        empty={{ title: past ? 'No past bookings yet' : 'No bookings in this range' }}
      />
      {pagination && (
        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          pageSize={pagination.limit}
          onPage={(p) => { setExpanded(null); setQuery({ page: p }); }}
          noun="bookings"
        />
      )}
      <ConfirmDialog
        open={Boolean(cancelling)}
        title={`Cancel the booking of ${cancelling?.room}?`}
        message={(
          <div className="stack-sm">
            <p>Everyone in the group gets an email with the reason.</p>
            <Field label="Reason" optional>
              <TextArea rows={2} maxLength={200} value={reason} placeholder="cancelled by the administration" onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
        )}
        confirmLabel="Cancel booking"
        cancelLabel="Keep it"
        destructive
        loading={working}
        onConfirm={cancel}
        onCancel={() => setCancelling(null)}
      />
    </Panel>
  );
}

// Under a clicked booking: the students in it (name, student ID, email)
function BookingDetails({ booking }) {
  return (
    <table className="booking-students">
      <thead>
        <tr><th>Student</th><th>Student ID</th><th>Email</th></tr>
      </thead>
      <tbody>
        {booking.members.map((m) => (
          <tr key={m.id}>
            <td>{m.fullName}</td>
            <td className="tabular">{m.studentId}</td>
            <td>{m.gucEmail ? <a href={`mailto:${m.gucEmail}`}>{m.gucEmail}</a> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RoomsTab({ query, setQuery }) {
  const toast = useToast();
  const part = query.part || 'C2';
  const filters = { part, ...(query.staff && { isStaffRoom: query.staff === 'yes' }) };
  const { data, error, loading, setData } = useLoad(() => api.get('/room-bookings/rooms', filters).then((r) => r.data), [part, query.staff]);
  const [confirming, setConfirming] = useState(null);
  const [working, setWorking] = useState(false);

  async function toggle(room) {
    setWorking(true);
    try {
      const { data: result } = await api.patch(`/room-bookings/rooms/${room.code}`, { isStaffRoom: !room.isStaffRoom });
      setData((rows) => rows.map((r) => (r.code === room.code ? { ...r, isStaffRoom: result.room.isStaffRoom, upcomingBookings: result.room.isStaffRoom ? 0 : r.upcomingBookings } : r)));
      toast.success(result.room.isStaffRoom
        ? `${room.code} is now a staff room${result.cancelledBookings ? `; ${result.cancelledBookings} booking(s) were cancelled and their students emailed` : ''}.`
        : `${room.code} can be booked by students again.`);
      setConfirming(null);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  const columns = [
    { key: 'code', header: 'Room', render: (r) => <strong>{r.code}</strong> },
    { key: 'floor', header: 'Floor', render: (r) => `Floor ${r.floor}` },
    { key: 'type', header: 'Use', render: (r) => (r.isStaffRoom ? <Badge tone="warning">Staff room</Badge> : <Badge tone="success">Study room</Badge>) },
    { key: 'upcoming', header: 'Upcoming bookings', align: 'end', render: (r) => r.upcomingBookings },
    {
      key: 'actions', header: '', action: true,
      render: (r) => (
        <Button size="sm" onClick={() => (r.isStaffRoom || !r.upcomingBookings ? toggle(r) : setConfirming(r))} disabled={working}>
          {r.isStaffRoom ? 'Make bookable' : 'Mark as staff room'}
        </Button>
      ),
    },
  ];

  return (
    <Panel
      title={`Part ${part}`}
      description="Staff rooms never show as free. Marking a room cancels its upcoming bookings."
      actions={(
        <div className="room-filters">
          <Select aria-label="Part" value={part} onChange={(e) => setQuery({ part: e.target.value })}>
            {PARTS.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
          <Select aria-label="Use" value={query.staff ?? ''} onChange={(e) => setQuery({ staff: e.target.value })}>
            <option value="">All rooms</option>
            <option value="no">Study rooms</option>
            <option value="yes">Staff rooms</option>
          </Select>
        </div>
      )}
    >
      {error && <Notice tone="danger">{error.message}</Notice>}
      <DataTable columns={columns} rows={data ?? []} rowKey={(r) => r.code} loading={loading && !data} empty={{ title: 'No rooms match' }} />
      <ConfirmDialog
        open={Boolean(confirming)}
        title={`Mark ${confirming?.code} as a staff room?`}
        message={`It has ${confirming?.upcomingBookings} upcoming booking(s). They will be cancelled and their students emailed.`}
        confirmLabel="Mark as staff room"
        destructive
        loading={working}
        onConfirm={() => toggle(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </Panel>
  );
}
