// Req 47: the student's current slot next to every alternative of the same course and type, with
// the seats left and the clashes each would cause in the student's week (the slot being given up
// doesn't count). Usable ones (a free seat, no clash) come first. Read-only: approving one is req 48.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { Button, DataTable, Spinner, StatusBadge } from '../../components/ui';

const DAY_NAMES = { Sat: 'Saturday', Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday' };
const when = (slot) => `${DAY_NAMES[slot.day] ?? slot.day} ${slot.startTime}-${slot.endTime}`;

// How an alternative fits: usable, full, or clashing
function fitOf(slot) {
  if (slot.full) return { label: 'Full', tone: 'danger' };
  if (slot.clashes.length) return { label: 'Clash', tone: 'warning' };
  return { label: 'Fits', tone: 'success' };
}

const columns = [
  {
    key: 'group',
    header: 'Group',
    render: (slot) => (
      <span>
        {slot.type} {slot.groupNumber}
        {slot.lectureGroup != null && <span className="muted"> · lecture {slot.lectureGroup}</span>}
        {slot.sameLectureGroup && <span className="slot-alt-tag"> (their lecture group)</span>}
      </span>
    ),
  },
  { key: 'when', header: 'Day and time', render: (slot) => <span className="tabular">{when(slot)}</span> },
  { key: 'room', header: 'Room', render: (slot) => slot.room ?? '—' },
  { key: 'instructor', header: 'Instructor', render: (slot) => slot.instructor ?? '—' },
  {
    key: 'seats',
    header: 'Seats left',
    numeric: true,
    render: (slot) => (
      <span className="tabular">
        {slot.remainingCapacity} <span className="muted">of {slot.maxCapacity}</span>
      </span>
    ),
  },
  {
    key: 'clashes',
    header: 'Clashes with',
    render: (slot) => (slot.clashes.length ? slot.clashes.join('; ') : <span className="muted">Nothing</span>),
  },
  {
    key: 'fit',
    header: 'Fit',
    render: (slot) => {
      const fit = fitOf(slot);
      return <StatusBadge status={fit.label} tone={fit.tone} testId="slot-alt-fit" />;
    },
  },
];

// onApprove(slot): when given (the request is pending), each alternative that fits can be approved
// from here (req 48); reloadKey: changes after a decision, so the seats are read again
export function SlotAlternatives({ requestId, onApprove, reloadKey }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError('');
    api
      .get(`/slot-change-requests/${requestId}/alternatives`)
      .then((data) => !cancelled && setResult(data))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [requestId, reloadKey]);

  // Req 48: approve straight from the comparison; only an alternative that fits can be chosen
  const tableColumns = onApprove
    ? [
        ...columns,
        {
          key: 'approve',
          header: 'Decision',
          render: (slot) => (
            <Button size="sm" variant="secondary" disabled={!slot.usable} onClick={() => onApprove(slot)} testId="slot-alt-approve">
              Approve this slot
            </Button>
          ),
        },
      ]
    : columns;

  return (
    <section className="panel slot-change-block" aria-labelledby="slot-alt-title" data-testid="slot-alternatives">
      <h2 id="slot-alt-title">Compare alternatives</h2>
      {error ? (
        <p role="alert" className="notice notice-danger" data-testid="slot-alt-error">
          {error}
        </p>
      ) : !result ? (
        <Spinner label="Loading the alternatives" />
      ) : (
        <>
          <p data-testid="slot-alt-current">
            <span className="muted">Current: </span>
            {result.current.type} {result.current.groupNumber}, {when(result.current)}, room {result.current.room}
            <span className="muted">
              {' '}
              · {result.current.remainingCapacity} of {result.current.maxCapacity} seats left
            </span>
          </p>
          <p className="muted" data-testid="slot-alt-summary">
            {result.summary.alternatives === 0
              ? `No other ${result.componentType.toLowerCase()} of ${result.course?.code ?? 'this course'} is open to this student in the term.`
              : `${result.summary.usable} of ${result.summary.alternatives} fit: ${result.summary.full} full, ${result.summary.clashing} clash with the student's week.`}
          </p>
          {result.summary.alternatives > 0 && (
            <DataTable
              columns={tableColumns}
              rows={result.alternatives}
              rowKey="slotId"
              caption={`Alternatives to ${result.current.type} ${result.current.groupNumber}`}
              testId="slot-alt"
            />
          )}
        </>
      )}
    </section>
  );
}
