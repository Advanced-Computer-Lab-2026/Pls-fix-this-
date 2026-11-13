// Req 68: one mandatory-course removal request, opened from a row of the Coordinator's list.
// Req 69: the Coordinator approves or rejects a pending request with a response note.
import { useEffect, useId, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, ConfirmDialog, Icon, Spinner, StatusBadge, useToast } from '../../components/ui';
import { STATUS_TONES, formatDateTime, reasonLabel } from './removalFormat.js';
import '../students/students.css';
import './removals.css';

const NOTE_MAX = 1000;
const DECISION_TEXT = {
  Approved: {
    title: 'Approve the removal',
    hint: 'The course leaves the student’s mandatory list and any unprocessed draft schedule.',
    confirm: 'Approve',
    tone: 'primary',
  },
  Rejected: {
    title: 'Reject the removal',
    hint: 'The course stays mandatory for the student.',
    confirm: 'Reject',
    tone: 'danger',
  },
};

// The decision dialog: the response note is required for both decisions
function DecisionDialog({ decision, requestId, onClose, onDecided }) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const text = DECISION_TEXT[decision];

  useEffect(() => {
    setNote('');
    setError('');
  }, [decision]);

  async function submit() {
    setSaving(true);
    setError('');
    try {
      const data = await api.patch(`/mandatory-removals/${requestId}/decision`, {
        decision,
        responseNote: note.trim(),
      });
      onDecided(data.removalRequest);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ConfirmDialog
      open={!!decision}
      title={text?.title ?? ''}
      confirmLabel={text?.confirm}
      tone={text?.tone}
      loading={saving}
      confirmDisabled={!note.trim()}
      onConfirm={submit}
      onCancel={onClose}
      testId="decision-dialog"
      message={
        text && (
          <div className="removal-form">
            <p className="removal-hint">{text.hint}</p>
            <div className="field">
              <label htmlFor={noteId} className="field-label">
                Response note
              </label>
              <textarea
                id={noteId}
                className="field-control"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={NOTE_MAX}
                aria-describedby={`${noteId}-hint`}
                data-testid="decision-note"
              />
              <p id={`${noteId}-hint`} className="field-hint">
                Required. The Advisor reads it with the decision ({note.trim().length}/{NOTE_MAX}).
              </p>
            </div>
            {error && (
              <p role="alert" className="removal-error" data-testid="decision-error">
                {error}
              </p>
            )}
          </div>
        )
      }
    />
  );
}

function fieldsOf(request) {
  const { student, requestedBy } = request;
  return [
    { key: 'status', label: 'Status', value: <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} /> },
    { key: 'submittedAt', label: 'Submitted', value: formatDateTime(request.submittedAt) },
    { key: 'studentId', label: 'Student ID', value: student.studentId },
    { key: 'studentName', label: 'Student', value: student.fullName },
    { key: 'studentEmail', label: 'Student GUC email', value: student.gucEmail },
    { key: 'major', label: 'Major and semester', value: student.major && `${student.major}, semester ${student.currentSemester}` },
    { key: 'course', label: 'Course', value: `${request.courseCode} ${request.courseName}` },
    { key: 'creditHours', label: 'Credit hours', value: request.creditHours },
    { key: 'reason', label: 'Reason', value: reasonLabel(request.reason) },
    request.pairedCourseCode && { key: 'pairedCourseCode', label: 'Cannot be taken with', value: request.pairedCourseCode },
    {
      key: 'requestedBy',
      label: 'Requested by',
      value: requestedBy && (
        <>
          {requestedBy.fullName}
          <span className="muted"> · {requestedBy.gucEmail}</span>
        </>
      ),
    },
  ].filter(Boolean);
}

export function RemovalRequestDetailsPage() {
  const { id } = useParams();
  const location = useLocation();
  const toast = useToast();
  const [request, setRequest] = useState(null);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null);
  // Back returns to where the request was opened: a student's Mandatory candidates tab (with that
  // page's own router state, so its back link still works), or the list with its search and filters
  const [back] = useState(() => {
    const from = location.state?.fromStudent;
    if (from) return { to: from.path, state: from.state, label: from.label };
    return { to: `/mandatory-removals${location.state?.fromList ?? ''}`, state: undefined, label: 'Mandatory-course removals' };
  });

  useEffect(() => {
    let cancelled = false;
    setRequest(null);
    setError('');
    api
      .get(`/mandatory-removals/${id}`)
      .then((data) => !cancelled && setRequest(data.removalRequest))
      .catch(
        (err) =>
          !cancelled && setError(err.status === 404 || err.status === 400 ? 'Removal request not found' : err.message)
      );
    return () => {
      cancelled = true;
    };
  }, [id]);

  const backLink = (
    <Link to={back.to} state={back.state} className="student-back" data-testid="removal-back">
      <Icon name="chevronLeft" size={16} />
      {back.label}
    </Link>
  );

  if (error) {
    return (
      <div className="page" data-testid="removal-page">
        {backLink}
        <p role="alert" className="removal-error" data-testid="removal-error">
          {error}
        </p>
      </div>
    );
  }
  if (!request) return <Spinner fullPage label="Loading removal request" />;

  return (
    <div className="page" data-testid="removal-page">
      {backLink}
      <header className="page-header">
        <div>
          <h1 data-testid="removal-title">
            {request.courseCode} for {request.student.fullName}
          </h1>
          <p>Request to remove a course from the student’s mandatory list</p>
        </div>
        {request.status === 'Pending' && (
          <div className="row" data-testid="removal-actions">
            <Button variant="danger" onClick={() => setDeciding('Rejected')} testId="removal-reject">
              Reject
            </Button>
            <Button onClick={() => setDeciding('Approved')} testId="removal-approve">
              Approve
            </Button>
          </div>
        )}
      </header>

      <section className="panel" aria-label="Request">
        <dl className="student-fields">
          {fieldsOf(request).map((field) => (
            <div key={field.key} className="student-field" data-testid={`removal-field-${field.key}`}>
              <dt>{field.label}</dt>
              <dd>{field.value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="panel removal-block" aria-labelledby="removal-details-title">
        <h2 id="removal-details-title">Advisor’s explanation</h2>
        <p className="removal-text" data-testid="removal-details">
          {request.details}
        </p>
      </section>

      <section className="panel removal-block" aria-labelledby="removal-decision-title">
        <h2 id="removal-decision-title">Decision</h2>
        {request.status === 'Pending' ? (
          <p className="muted" data-testid="removal-decision">
            Waiting for a decision. Approve or reject it with a response note.
          </p>
        ) : (
          <div data-testid="removal-decision">
            <p>
              <StatusBadge status={request.status} tone={STATUS_TONES[request.status]} /> by{' '}
              {request.decidedBy?.fullName ?? '—'} on {formatDateTime(request.decidedAt)}
            </p>
            {request.responseNote && <p className="removal-text">{request.responseNote}</p>}
          </div>
        )}
      </section>

      <DecisionDialog
        decision={deciding}
        requestId={request.id}
        onClose={() => setDeciding(null)}
        onDecided={(updated) => {
          setDeciding(null);
          setRequest(updated);
          toast.success(
            updated.status === 'Approved'
              ? `${updated.courseCode} is no longer mandatory for ${updated.student.fullName}`
              : `Removal of ${updated.courseCode} rejected; it stays mandatory`
          );
        }}
      />
    </div>
  );
}
