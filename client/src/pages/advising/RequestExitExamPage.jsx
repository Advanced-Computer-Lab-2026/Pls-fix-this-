// Req 108 (Team 2): an Advisor requests an exit exam for one of their advising students, on a screen
// of its own. Before anything is filled in it says whether an exit exam is possible: only for the
// student's ONE remaining failed course, with no other request waiting. If not, it says why and
// what to do; if so, the course is already chosen and the Advisor gives the reason and explanation.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Badge, Button, Field, Notice, Panel, Skeleton, TextArea, useToast } from '../../components/ui';
import { RequestBlockers, RuleCheck } from './RequestBlockers.jsx';
import './extra-hours-request.css';

const MAX_EXPLANATION = 1000;
// Req 108: why the course cannot be placed in the next Winter, Spring or Summer term
// (the server keeps the full wording; the cards stay short)
const REASONS = [
  { value: 'not_offered', label: 'Not offered', text: 'Not in the next terms' },
  { value: 'no_valid_placement', label: 'No valid placement', text: 'No term left that fits' },
  { value: 'other', label: 'Other reason', text: 'Explain it below' },
];

export function RequestExitExamPage() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const back = `/advising/${studentId}?tab=exit`;

  const { data: eligibility, error: eligibilityError } = useLoad(
    () => api.get('/exit-exam-requests/eligibility', { studentId }).then((d) => d.data),
    [studentId]
  );
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const course = eligibility?.course;
  const written = explanation.trim().length > 0;
  const blockedBy = !reason ? 'Choose why the course cannot be placed.' : !written ? 'Write a short explanation for the Coordinator.' : '';

  async function send() {
    setSaving(true);
    setError('');
    try {
      await api.post('/exit-exam-requests', { studentId, courseId: course.id, reason, explanation: explanation.trim() });
      toast.success(`Exit exam in ${course.courseCode} requested. The Coordinator has been notified.`);
      navigate(back, { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const student = eligibility?.student;
  const first = student?.fullName?.split(' ')[0] ?? 'this student';
  return (
    <div className="eh-page">
      <PageHeader
        title="Request an exit exam"
        subtitle={student ? `${student.fullName} · ${student.studentId} · ${student.major} semester ${student.currentSemester}` : studentId}
        back={{ to: back, label: 'Back to the student' }}
      />

      {eligibilityError && (
        <Notice tone="danger" title={eligibilityError.status === 403 ? 'Not your advising student' : 'Couldn’t check the eligibility'}>
          {eligibilityError.message}
        </Notice>
      )}
      {!eligibility && !eligibilityError && <Skeleton width="100%" height="10rem" />}

      {eligibility && !eligibility.canRequest && (
        <>
          <RequestBlockers title={`An exit exam can’t be requested for ${first}`} blockers={eligibility.blockers} />
          {eligibility.remainingFailed.length > 0 && (
            <Panel title="Remaining failed courses" description="Failed courses the student is not retaking this term.">
              <ul className="eh-lines">
                {eligibility.remainingFailed.map((c) => (
                  <li key={c.courseCode} className="inline-between">
                    <span>
                      <strong>{c.courseCode}</strong> <span className="text-secondary">· {c.courseName}</span>
                    </span>
                    <Badge tone="danger">{c.grade}</Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}

      {eligibility?.canRequest && (
        <div className="split eh-split ee-split">
          <div className="stack">
            {/* The course itself is shown at the top of the summary */}
            <Panel title="Reason" description="Why it can’t be placed in the next Winter, Spring or Summer term.">
              <div className="ee-reasons" role="radiogroup" aria-label="Reason">
                {REASONS.map((r) => (
                  <label key={r.value} className={`eh-course ee-reason${reason === r.value ? ' is-on' : ''}`}>
                    <input type="radio" name="reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} />
                    <span className="eh-course-check ee-radio" aria-hidden="true">{reason === r.value && <span className="ee-dot" />}</span>
                    <span className="eh-course-main">
                      <strong>{r.label}</strong>
                      <span className="text-footnote text-secondary">{r.text}</span>
                    </span>
                  </label>
                ))}
              </div>
            </Panel>

            <Panel title="Explanation" description="For the Coordinator; the student sees it too." className="ee-explanation">
              <Field label="Explanation" hint={`${explanation.length}/${MAX_EXPLANATION}`}>
                <TextArea
                  value={explanation}
                  maxLength={MAX_EXPLANATION}
                  rows={4}
                  placeholder={`e.g. ${course.courseCode} is only offered in Winter, and the student graduates in Spring.`}
                  onChange={(e) => setExplanation(e.target.value)}
                />
              </Field>
            </Panel>
          </div>

          <aside className="ee-summary">
            <Panel title="Request summary" className="ee-summary-panel">
              <div className="ee-summary-body">
                <div className="ee-summary-course">
                  <span className="text-footnote text-secondary">Exit exam in</span>
                  <strong className="ee-summary-code">{course.courseCode}</strong>
                  <span className="text-callout">{course.courseName}</span>
                  <span className="inline text-footnote text-secondary">
                    <Badge tone="danger">Failed · {course.grade}</Badge>
                    {course.creditHours != null && <span>{course.creditHours} hours</span>}
                    <span>Last attempt {course.lastAttempt}</span>
                  </span>
                </div>
                <ul className="eh-checks">
                  <RuleCheck passed title="Exactly one remaining failed course" detail={`${course.courseCode} (${course.grade})`} />
                  <RuleCheck passed title="No other exit-exam request waiting" />
                  <RuleCheck passed={Boolean(reason)} title="Reason chosen" detail={reason ? REASONS.find((r) => r.value === reason).label : 'Not chosen yet'} />
                  <RuleCheck passed={written} title="Explanation written" detail={written ? `${explanation.trim().length} characters` : 'Still empty'} />
                </ul>

                <div className="ee-summary-actions">
                  {error && (
                    <Notice tone="danger" title="The request wasn’t sent">
                      {error}
                    </Notice>
                  )}
                  <Button variant="primary" onClick={send} loading={saving} disabled={Boolean(blockedBy)} data-testid="exit-exam-submit">
                    Request exit exam in {course.courseCode}
                  </Button>
                  {blockedBy && <p className="text-footnote text-secondary">{blockedBy}</p>}
                  <p className="text-footnote text-secondary">The Coordinator approves or rejects it; you and the student are notified.</p>
                </div>
              </div>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
