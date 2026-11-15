// Req 61: the courses an advising student must take again: failed ones and unattended ones
// (absent, or an earlier-semester course never taken). For the advisor's and coordinator's tab.
// Req 64: each course shows its latest removal request, and the student's assigned Advisor can
// ask for a course to be removed. Req 69: approved courses are listed apart, with the note, and a
// Coordinator can open a pending request from here to approve or reject it.
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Button, DataTable, Spinner, StatusBadge, useToast } from '../../components/ui';
import { RemovalRequestDialog } from '../mandatory-removals/RemovalRequestDialog.jsx';
import { STATUS_TONES, formatDateTime, reasonLabel } from '../mandatory-removals/removalFormat.js';
import '../mandatory-removals/removals.css';

const REASONS = {
  failed: { label: 'Failed', tone: 'danger' },
  unattended: { label: 'Unattended', tone: 'warning' },
};

function lastAttemptText(attempt) {
  if (!attempt) return 'Never taken';
  return `${attempt.season} ${attempt.academicYear} · ${attempt.grade} (${attempt.attempt})`;
}

// Req 69: the courses the Coordinator approved for removal, in the same table style as the list
const REMOVED_COLUMNS = [
  { key: 'courseCode', header: 'Code' },
  { key: 'courseName', header: 'Course' },
  { key: 'creditHours', header: 'Hours', numeric: true },
  {
    key: 'reason',
    header: 'Removal reason',
    render: (row) => (
      <span className="removal-reason">
        {reasonLabel(row.reason)}
        {row.pairedCourseCode && <span className="removal-sub">With {row.pairedCourseCode}</span>}
      </span>
    ),
  },
  {
    key: 'decidedAt',
    header: 'Approved',
    render: (row) => (
      <>
        {formatDateTime(row.decidedAt)}
        <span className="removal-sub">by {row.decidedBy?.fullName ?? 'the Coordinator'}</span>
      </>
    ),
  },
  {
    key: 'responseNote',
    header: 'Coordinator’s note',
    render: (row) => <span className="removal-note">{row.responseNote ?? '-'}</span>,
  },
];

// A course can be requested again only when it has no request yet or its latest was rejected
const canAskFor = (request) => !request || request.status === 'Rejected';

function buildColumns({ requestFor, canRequest, onRequest, canReview, onReview }) {
  return [
    { key: 'courseCode', header: 'Code' },
    { key: 'courseName', header: 'Course' },
    {
      key: 'reason',
      header: 'Reason',
      render: (row) => {
        const reason = REASONS[row.reason] ?? { label: row.reason };
        return <StatusBadge status={reason.label} tone={reason.tone} testId="mandatory-reason" />;
      },
    },
    { key: 'creditHours', header: 'Hours', numeric: true },
    { key: 'lastAttempt', header: 'Last attempt', render: (row) => lastAttemptText(row.lastAttempt) },
    {
      key: 'removal',
      header: 'Removal request',
      render: (row) => {
        const request = requestFor(row.courseCode);
        return (
          <div className="removal-cell-actions">
            {request ? (
              <span title={reasonLabel(request.reason)}>
                <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} testId="mandatory-removal-status" />
              </span>
            ) : (
              <span className="muted">None</span>
            )}
            {canReview && request?.status === 'Pending' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  onReview(request);
                }}
                testId={`mandatory-review-${row.courseCode}`}
              >
                Review
              </Button>
            )}
            {canRequest && canAskFor(request) && (
              <Button
                variant="secondary"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  onRequest(row);
                }}
                testId={`mandatory-request-${row.courseCode}`}
              >
                Request removal
              </Button>
            )}
          </div>
        );
      },
    },
  ];
}

export function MandatoryCandidates({ studentId, testId = 'mandatory' }) {
  const toast = useToast();
  const { user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [rows, setRows] = useState(null);
  const [requests, setRequests] = useState({ removalRequests: [], canRequest: false });
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(null);

  const loadRequests = useCallback(
    () =>
      api
        .get(`/mandatory-removals/students/${studentId}`)
        .then((data) => setRequests({ removalRequests: data.removalRequests ?? [], canRequest: !!data.canRequest })),
    [studentId]
  );

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setError('');
    api
      .get(`/advising/students/${studentId}/mandatory-candidates`)
      .then((data) => !cancelled && setRows(data.mandatoryCandidates ?? []))
      .catch((err) => !cancelled && setError(err.message));
    // The requests are extra: without them the table still shows the mandatory courses
    loadRequests().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [studentId, loadRequests]);

  if (error) {
    return (
      <p role="alert" className="notice notice-danger" data-testid={`${testId}-error`}>
        {error}
      </p>
    );
  }
  if (!rows) return <Spinner label="Loading mandatory courses" />;

  // Requests come newest first, so the first one per course is its latest
  const requestFor = (courseCode) => requests.removalRequests.find((r) => r.courseCode === courseCode);
  // Only Coordinators decide (req 69). The request page's back link returns to this student's page,
  // keeping the router state that page was opened with.
  const openRequest = (request) =>
    navigate(`/mandatory-removals/${request.id}`, {
      state: {
        fromStudent: {
          path: `${location.pathname}${location.search}`,
          state: location.state,
          label: request.student?.fullName ?? studentId,
        },
      },
    });
  const columns = buildColumns({
    requestFor,
    canRequest: requests.canRequest,
    onRequest: setAsking,
    canReview: user?.role === 'coordinator',
    onReview: openRequest,
  });
  // Req 69: approved courses are no longer in the mandatory list, so they are shown apart
  const removed = requests.removalRequests.filter(
    (r) => r.status === 'Approved' && !rows.some((row) => row.courseCode === r.courseCode)
  );

  const removedId = `${testId}-removed`;

  return (
    <>
      {/* Both lists at a glance, with a jump to the removed courses below the table */}
      <p className="removal-tab-summary" data-testid={`${testId}-summary`}>
        <span>
          <strong>{rows.length}</strong> mandatory {rows.length === 1 ? 'course' : 'courses'}
        </span>
        {removed.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <a href={`#${removedId}`} className="removal-summary-link">
              <strong>{removed.length}</strong> removed after approval
            </a>
          </>
        )}
      </p>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey="courseCode"
        emptyMessage="No mandatory courses"
        caption="Mandatory course candidates"
        testId={testId}
      />
      {removed.length > 0 && (
        <section id={removedId} className="removal-removed-section" aria-labelledby={`${removedId}-title`} data-testid={removedId}>
          <h3 id={`${removedId}-title`} className="removal-removed-title">
            Removed from the mandatory list
            <StatusBadge status={`${removed.length} approved`} tone="success" />
          </h3>
          <p className="removal-hint">
            The Coordinator approved these removals: the student no longer has to take these courses now, and
            they were taken out of any unprocessed draft schedule.
          </p>
          <DataTable
            columns={REMOVED_COLUMNS}
            rows={removed}
            rowKey="id"
            caption="Courses removed from the mandatory list"
            testId={removedId}
          />
        </section>
      )}
      <RemovalRequestDialog
        open={!!asking}
        studentId={studentId}
        course={asking}
        onClose={() => setAsking(null)}
        onSaved={(request) => {
          setAsking(null);
          toast.success(`Removal of ${request.courseCode} sent to the Coordinator`);
          loadRequests().catch(() => {});
        }}
      />
    </>
  );
}
