// A back-to-back request waiting for the coordinator: who asks, the exams in the order they would be
// sat (with their times), how long it takes, and Approve / Don't approve. The approval dialog asks
// for the hall and which exam comes first, and shows the times that order gives.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, Dialog, Field, Input, Notice, TextArea } from '../../components/ui';
import { ROLE_LABEL, formatDay, hours, time12, when } from './examFormat.js';

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// The clashing exams one after the other from the earliest start, the first one first
export function backToBackOrder(clash, firstCode) {
  const codes = clash.choice?.backToBack ?? clash.exams.map((e) => e.courseCode);
  const exams = codes.map((code) => clash.exams.find((e) => e.courseCode === code)).filter(Boolean);
  const first = exams.find((e) => e.courseCode === firstCode) ?? exams[0];
  const ordered = [first, ...exams.filter((e) => e !== first)];
  let at = Math.min(...exams.map((e) => toMinutes(e.startTime)));
  return ordered.map((e) => {
    const row = { ...e, start: toTime(at), end: toTime(at + e.durationMinutes) };
    at += e.durationMinutes;
    return row;
  });
}

function Sequence({ rows }) {
  return (
    <ol className="b2b-sequence">
      {rows.map((r, i) => (
        <li key={r.id}>
          <span className="b2b-step">{i + 1}</span>
          <span className="b2b-course">
            <strong>{r.courseCode}</strong>
            <span className="text-secondary">{r.courseName}</span>
          </span>
          <span className="b2b-time">{time12(r.start)} – {time12(r.end)}</span>
        </li>
      ))}
    </ol>
  );
}

export function RequestCard({ clash, onApprove, onReject, showStudent = true }) {
  const rows = backToBackOrder(clash);
  return (
    <article className="b2b-card">
      <header className="b2b-head">
        <div>
          {showStudent && (
            <p className="b2b-student">
              <strong>{clash.student.fullName}</strong> <span className="text-secondary">{clash.student.studentId}</span>
              {clash.student.advisor && <span className="text-secondary"> · advisor {clash.student.advisor.fullName}</span>}
            </p>
          )}
          <p className="text-callout">
            Back-to-back {clash.kind}s on <strong>{formatDay(clash.exams[0].date, true)}</strong>
          </p>
        </div>
        <Badge tone="warning">{hours(clash.choice.totalMinutes)} in the hall</Badge>
      </header>
      <Sequence rows={rows} />
      {clash.choice.note && <blockquote className="b2b-note">“{clash.choice.note}”</blockquote>}
      <footer className="b2b-foot">
        <span className="text-footnote text-secondary">
          Asked by the {ROLE_LABEL[clash.choice.byRole].toLowerCase()}, {when(clash.choice.at)}
          {' · '}<Link to={`/exam-clashes/${clash.id}`}>Details</Link>
        </span>
        {clash.canDecide && (
          <span className="exam-row-actions">
            <Button variant="destructive" size="sm" onClick={() => onReject(clash)}>Don’t approve</Button>
            <Button variant="primary" size="sm" icon="check" onClick={() => onApprove(clash)}>Approve</Button>
          </span>
        )}
      </footer>
    </article>
  );
}

// mode: 'approve' | 'reject' | null
export function DecisionDialog({ mode, clash, working, onClose, onSubmit }) {
  const [form, setForm] = useState({ hall: '', firstCourseCode: '', note: '' });
  const [last, setLast] = useState(null);
  const key = mode && clash ? `${mode}-${clash.id}` : null;
  if (key !== last) {
    setLast(key);
    if (key) setForm({ hall: '', firstCourseCode: clash.choice?.backToBack?.[0] ?? '', note: '' });
  }
  if (!clash) return null;
  const approve = mode === 'approve';
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));
  const codes = clash.choice?.backToBack ?? [];

  return (
    <Dialog
      open={Boolean(mode)}
      wide={approve}
      title={approve ? `Approve back-to-back for ${clash.student.fullName}` : `Don’t approve back-to-back for ${clash.student.fullName}`}
      description={approve
        ? 'Choose the hall and which exam comes first. The student stays supervised between the exams and gets a confirmation email.'
        : 'The choice is cleared, and the student and their advisor are told to choose another way before the deadline.'}
      submitLabel={approve ? 'Approve' : 'Don’t approve'}
      destructive={!approve}
      submitting={working}
      submitDisabled={approve && (!form.hall.trim() || !form.firstCourseCode)}
      onSubmit={() => onSubmit(approve
        ? { decision: 'approve', hall: form.hall, firstCourseCode: form.firstCourseCode, note: form.note }
        : { decision: 'reject', note: form.note })}
      onClose={onClose}
    >
      {approve && (
        <>
          <Field label="Hall">
            <Input value={form.hall} onChange={set('hall')} placeholder="H12" maxLength={40} autoFocus />
          </Field>
          <fieldset className="b2b-order">
            <legend className="field-label">Which exam comes first</legend>
            {codes.map((code) => (
              <label key={code} className={`b2b-order-option${form.firstCourseCode === code ? ' is-chosen' : ''}`}>
                <input type="radio" name="first" value={code} checked={form.firstCourseCode === code} onChange={set('firstCourseCode')} />
                <span><strong>{code}</strong> first</span>
              </label>
            ))}
          </fieldset>
          {form.firstCourseCode && <Sequence rows={backToBackOrder(clash, form.firstCourseCode)} />}
        </>
      )}
      {!approve && <Notice tone="warning">Tell the student why, so they can choose well.</Notice>}
      <Field label={approve ? 'Note to the student' : 'Reason'} optional={approve}>
        <TextArea rows={2} maxLength={500} value={form.note} onChange={set('note')} />
      </Field>
    </Dialog>
  );
}
