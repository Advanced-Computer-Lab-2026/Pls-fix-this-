// Req 46: one advising student's slot-change request, opened from a row of the Advisor's or
// Coordinator's list (reqs 43-45). Shows the student, the slot they want changed, their preference
// note, the alternatives to compare (req 47) and the response once there is one. Back returns to the
// list with its search and filters.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { formatDateTime } from '../../lib/format.js';
import { Button, Icon, Spinner, StatusBadge, useToast } from '../../components/ui';
// Req 48: approve or reject
import { SlotChangeDecisionDialog } from './SlotChangeDecisionDialog.jsx';
import { STATUS_TONES, slotText } from './slotChangeFormat.js';
// Req 47: compare the current slot with the alternatives
import { SlotAlternatives } from './SlotAlternatives.jsx';
import '../students/students.css';
import './slotChanges.css';

function fieldsOf(request) {
  const { student, course } = request;
  return [
    { key: 'status', label: 'Status', value: <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} /> },
    { key: 'createdAt', label: 'Submitted', value: formatDateTime(request.createdAt) },
    { key: 'studentId', label: 'Student ID', value: student.studentId },
    { key: 'studentName', label: 'Student', value: student.fullName },
    { key: 'studentEmail', label: 'Student GUC email', value: student.gucEmail },
    {
      key: 'major',
      label: 'Major and semester',
      value: student.major && `${student.major}, semester ${student.currentSemester}`,
    },
    {
      key: 'advisor',
      label: 'Advisor',
      value: student.advisor && (
        <>
          {student.advisor.fullName}
          <span className="muted"> · {student.advisor.gucEmail}</span>
        </>
      ),
    },
    { key: 'term', label: 'Term', value: request.term?.name },
    {
      key: 'course',
      label: 'Course',
      value: course && `${course.code} ${course.name}${course.creditHours ? ` (${course.creditHours} credit hours)` : ''}`,
    },
    { key: 'componentType', label: 'Component', value: request.componentType },
    { key: 'currentSlot', label: 'Current slot', value: slotText(request.currentSlot) },
    { key: 'schedule', label: 'Schedule status', value: request.schedule?.status ?? 'No schedule for this term' },
  ];
}

export function SlotChangeRequestDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  // Req 48: the decision being made ({ decision, slot? }), or null
  const [deciding, setDeciding] = useState(null);
  const toast = useToast();
  // Back returns to the list as it was: the same search, filters and page (kept from when the row was clicked)
  const [backTo] = useState(() => `/slot-change-requests${location.state?.fromList ?? ''}`);

  useEffect(() => {
    let cancelled = false;
    setRequest(null);
    setError('');
    api
      .get(`/slot-change-requests/${id}`)
      .then((data) => !cancelled && setRequest(data.request))
      .catch(
        (err) =>
          !cancelled && setError(err.status === 404 || err.status === 400 ? 'Slot-change request not found' : err.message)
      );
    return () => {
      cancelled = true;
    };
  }, [id]);

  const backLink = (
    <Link to={backTo} className="student-back" data-testid="slot-change-back">
      <Icon name="chevronLeft" size={16} />
      Slot-change requests
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="slot-change-page">
        {backLink}
        <p role="alert" className="notice notice-danger" data-testid="slot-change-error">
          {error}
        </p>
      </div>
    );
  }
  if (!request) return <Spinner fullPage label="Loading slot-change request" />;

  const { response } = request;
  const pending = request.status === 'Pending';
  return (
    <div className="page" data-testid="slot-change-page">
      {backLink}
      <header className="page-header">
        <div>
          <h1 data-testid="slot-change-title">
            {request.course?.code ?? 'Slot change'} {request.componentType} for {request.student.fullName ?? 'a student'}
          </h1>
          <p>Request to change one {request.componentType.toLowerCase()} slot in a completed advising schedule</p>
        </div>
        {/* Req 48: rejecting is here; approving picks a slot under Compare alternatives */}
        {pending && (
          <div className="row" data-testid="slot-change-actions">
            <Button variant="danger" onClick={() => setDeciding({ decision: 'Rejected' })} testId="slot-change-reject">
              Reject
            </Button>
          </div>
        )}
      </header>

      <SlotChangeDecisionDialog
        requestId={request.requestId}
        deciding={deciding}
        onClose={() => setDeciding(null)}
        onDecided={(answered) => {
          setDeciding(null);
          setRequest(answered);
          toast.success(answered.status === 'Approved' ? 'Approved: the student was moved' : 'Request rejected');
        }}
      />

      <section className="panel" aria-label="Request">
        <dl className="student-fields">
          {fieldsOf(request).map((field) => (
            <div key={field.key} className="student-field" data-testid={`slot-change-field-${field.key}`}>
              <dt>{field.label}</dt>
              <dd>{field.value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="panel slot-change-block" aria-labelledby="slot-change-note-title">
        <h2 id="slot-change-note-title">Student’s preference</h2>
        <p className={request.preferenceNote ? 'slot-change-text' : 'muted'} data-testid="slot-change-note">
          {request.preferenceNote || 'No preference note.'}
        </p>
      </section>

      {/* Req 47, and req 48's approve from the comparison while the request is pending */}
      <SlotAlternatives
        requestId={request.requestId}
        reloadKey={request.status}
        onApprove={pending ? (slot) => setDeciding({ decision: 'Approved', slot }) : undefined}
      />

      <section className="panel slot-change-block" aria-labelledby="slot-change-response-title">
        <h2 id="slot-change-response-title">Response</h2>
        {request.status === 'Withdrawn' ? (
          <p className="muted" data-testid="slot-change-response">
            The student withdrew this request on {formatDateTime(request.withdrawnAt)}.
          </p>
        ) : !response ? (
          <p className="muted" data-testid="slot-change-response">
            Waiting for an Advisor or Coordinator to respond.
          </p>
        ) : (
          <div data-testid="slot-change-response">
            <p>
              <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} /> by{' '}
              {response.respondedBy ? `${response.respondedBy.name} (${response.respondedBy.role})` : '—'} on{' '}
              {formatDateTime(response.respondedAt)}
            </p>
            {response.approvedSlot && (
              <p data-testid="slot-change-approved-slot">
                <span className="muted">Replacement slot: </span>
                {slotText(response.approvedSlot)}
              </p>
            )}
            {response.note && <p className="slot-change-text">{response.note}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
