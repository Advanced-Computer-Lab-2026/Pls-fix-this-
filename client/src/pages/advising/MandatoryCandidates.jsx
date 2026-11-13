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

  return (
    <>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey="courseCode"
        emptyMessage="No mandatory courses"
        caption="Mandatory course candidates"
        testId={testId}
      />
      {removed.length > 0 && (
        <section className="removal-block" aria-labelledby={`${testId}-removed-title`} data-testid={`${testId}-removed`}>
          <h3 id={`${testId}-removed-title`} className="removal-removed-title">
            Removed from the mandatory list
          </h3>
          <ul className="removal-removed">
            {removed.map((r) => (
              <li key={r.id}>
                <strong>{r.courseCode}</strong> {r.courseName}
                <span className="removal-sub">
                  {reasonLabel(r.reason)}. Approved by {r.decidedBy?.fullName ?? 'the Coordinator'} on{' '}
                  {formatDateTime(r.decidedAt)}
                </span>
                {r.responseNote && <span className="removal-sub">“{r.responseNote}”</span>}
              </li>
            ))}
          </ul>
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
