// Exam schedule: a term's midterms, finals and make-up finals on a calendar. Pressing an exam shows
// its course, its majors and what can be done with it. The administrator adds, moves and removes exams, swaps two exams and publishes; changes
// stay possible after publishing (the students are told and the clash cases follow). Coordinators
// see the schedule read-only. An exam can never be put at the time of another exam of its major and semester.
// The students' clashes have their own page (Student clashes); publishing midterms or finals opens a
// clash case for every advising student who has two exams at the same time.
import { useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useSession } from '../../session/SessionContext.jsx';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import {
  Button, ConfirmDialog, Dialog, EmptyState, Field, Input, Notice, Panel, Select, Skeleton, Tabs, Toolbar, useToast,
} from '../../components/ui';
import { StaffExamCalendar } from './StaffExamCalendar.jsx';
import { toMinutes } from './examCalendar.js';
import { KINDS, KIND_LABEL, examList, examTime, formatDay, time12, when } from './examFormat.js';
import './exams.css';

export function ExamSchedulePage() {
  const toast = useToast();
  const { user } = useSession();
  const isAdmin = user?.role === 'administrator';
  const { data: terms } = useTerms();
  const [query, setQuery] = useQueryState({ kind: 'midterm' });
  const termId = query.termId;
  const kind = KINDS.some((k) => k.id === query.kind) ? query.kind : 'midterm';
  const clashKind = kind !== 'makeup';

  const { data, error, loading, reload } = useLoad(() => (termId ? api.get('/exams', { termId, kind }).then((r) => r.data) : null), [termId, kind]);
  const report = useLoad(() => (termId && clashKind ? api.get('/exams/clash-report', { termId, kind }).then((r) => r.data) : null), [termId, kind]);
  const refresh = () => {
    reload();
    report.reload();
  };

  const [editing, setEditing] = useState(null); // { exam?: existing } for the add / edit dialog
  const [removing, setRemoving] = useState(null);
  const [swapping, setSwapping] = useState(null); // the first exam of a swap
  const [publishing, setPublishing] = useState(false);
  const [working, setWorking] = useState(false);
  const [pickedId, setPickedId] = useState(null); // the exam chosen on the calendar

  const published = data?.published;
  const exams = useMemo(() => data?.exams ?? [], [data]);
  const picked = exams.find((e) => e.id === pickedId) ?? null;
  // The exams some student can't sit, and how many students that is on each day
  const { clashing, tags } = useMemo(() => {
    const students = new Map();
    const codes = new Map(); // exam id -> the codes it clashes with
    for (const c of clashKind ? report.data?.studentClashes ?? [] : []) {
      const day = c.exams[0].date;
      students.set(day, (students.get(day) ?? new Set()).add(c.student?.id));
      for (const e of c.exams) codes.set(e.id, new Set([...(codes.get(e.id) ?? []), ...c.exams.filter((x) => x.id !== e.id).map((x) => x.courseCode)]));
    }
    return { clashing: codes, tags: new Map([...students].map(([day, who]) => [day, { text: `${who.size} student${who.size === 1 ? '' : 's'} clash`, tone: 'clash' }])) };
  }, [report.data, clashKind]);
  const items = useMemo(() => exams.map((e) => ({
    id: e.id, date: e.date, start: toMinutes(e.startTime), end: toMinutes(e.startTime) + e.durationMinutes, label: e.courseCode,
    tone: clashing.has(e.id) ? 'clash' : 'plain', about: `${e.courseCode}, ${e.courseName}`,
  })), [exams, clashing]);
  const clashCount = report.data?.summary.studentClashes ?? 0;

  async function remove() {
    setWorking(true);
    try {
      const { data: result } = await api.del(`/exams/${removing.id}`);
      toast.success(`${removing.courseCode} ${KIND_LABEL[kind].toLowerCase()} removed.${effectsText(result.effects)}`);
      setRemoving(null);
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  async function publish() {
    setWorking(true);
    try {
      const { data: result } = await api.post('/exams/publish', { termId, kind });
      toast.success(
        clashKind
          ? `${KINDS.find((k) => k.id === kind).label} published. ${result.casesOpened} advising student clash${result.casesOpened === 1 ? '' : 'es'} opened.`
          : 'Make-up finals published.'
      );
      setPublishing(false);
      refresh();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="clash-page">
      <PageHeader
        title="Exam schedule"
        subtitle="Enter the midterms, finals and make-up finals, check the clashes, then publish."
        actions={termId && isAdmin && (
          <>
            <Button icon="plus" onClick={() => setEditing({})}>Add exam</Button>
            {!published && <Button variant="primary" onClick={() => setPublishing(true)} disabled={!exams.length}>Publish</Button>}
          </>
        )}
      />
      <Toolbar>
        <TermSelect terms={terms} loading={loading && !data} />
      </Toolbar>
      <Tabs tabs={KINDS} value={kind} onChange={(id) => { setPickedId(null); setQuery({ kind: id }); }} />
      {error && <Notice tone="danger">{error.message}</Notice>}
      {published && (
        <Notice tone="success" title={`Published ${when(data.publishedAt)}`}>
          Students see these exams in their timetables. {isAdmin
            ? 'You can still change it: the students of a changed course are told, and the clash cases update (new clashes open, solved ones close).'
            : 'Only the administrator can change it.'}
        </Notice>
      )}

      {loading && !data ? (
        <Skeleton width="100%" height="12rem" />
      ) : !exams.length ? (
        <Panel>
          <EmptyState icon="terms" title={`No ${KINDS.find((k) => k.id === kind).label.toLowerCase()} yet`} action={termId && isAdmin && <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Add exam</Button>}>
            {kind === 'makeup'
              ? 'Make-up finals are in the first week of the next semester. A student whose finals clash may sit one of them here.'
              : 'Add one exam per course. Common courses have one exam shared by every major that takes them.'}
          </EmptyState>
        </Panel>
      ) : (
        <>
          {clashKind && report.data && (
            <Notice
              tone={clashCount ? 'warning' : 'success'}
              title={clashCount ? `${report.data.summary.students} student${report.data.summary.students === 1 ? ' has' : 's have'} two ${kind === 'final' ? 'finals' : 'midterms'} at the same time` : 'No student has two exams at the same time'}
              action={clashCount > 0 && <Button size="sm" to={`/exam-student-clashes?termId=${termId}&kind=${kind}`}>See student clashes</Button>}
            />
          )}
          <StaffExamCalendar
            key={`${termId}-${kind}`}
            items={items}
            tags={tags}
            hint="Press an exam to move, swap or remove it. Press a week to see its hours."
            picked={picked?.id ?? null}
            onPick={setPickedId}
            view={query.view === 'week' ? 'week' : 'month'}
            onView={(view) => setQuery({ view: view === 'week' ? 'week' : '' })}
          />
          {picked && (
            <section className="panel exam-picked" aria-label={picked.courseCode} aria-live="polite">
              <div className="exam-picked-text">
                <p><strong>{picked.courseCode}</strong> {picked.courseName}</p>
                <p className="text-callout">{formatDay(picked.date, true)}, {examTime(picked)}</p>
                <p className="text-footnote text-secondary">
                  {[
                    picked.cohorts.map((c) => `${c.major} ${c.semester}`).join(', '),
                    `${picked.registeredStudents} student${picked.registeredStudents === 1 ? '' : 's'}`,
                    clashing.has(picked.id) && `clashes with ${[...clashing.get(picked.id)].join(', ')}`,
                  ].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="exam-picked-actions">
                {isAdmin && (
                  <>
                    <Button onClick={() => setEditing({ exam: picked })}>Move</Button>
                    <Button icon="swap" onClick={() => setSwapping(picked)} disabled={exams.length < 2}>Swap</Button>
                    <Button variant="destructive" icon="trash" onClick={() => setRemoving(picked)}>Remove</Button>
                  </>
                )}
                <Button variant="plain" icon="close" iconOnly label="Close" onClick={() => setPickedId(null)} />
              </div>
            </section>
          )}
        </>
      )}

      <ExamDialog
        open={Boolean(editing)}
        exam={editing?.exam}
        termId={termId}
        kind={kind}
        defaultDuration={data?.defaultDuration}
        onClose={() => setEditing(null)}
        published={published}
        onSaved={() => {
          setEditing(null);
          refresh();
        }}
      />
      <SwapDialog
        first={swapping}
        exams={exams}
        onClose={() => setSwapping(null)}
        onSwapped={() => {
          setSwapping(null);
          refresh();
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        title={`Remove the ${removing?.courseCode} ${KIND_LABEL[kind].toLowerCase()}?`}
        message={published ? 'The exam is taken off the published schedule; its students are told, and clash cases update.' : 'The exam is taken off the schedule. You can add it again.'}
        confirmLabel="Remove"
        destructive
        loading={working}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={publishing}
        title={`Publish the ${KINDS.find((k) => k.id === kind).label.toLowerCase()}?`}
        message={
          clashKind
            ? `Students see the schedule, and every advising student with a clash (${clashCount} now) is told to choose how to sit the clashing exams. You can still change it afterwards.`
            : 'Students see the make-up finals. You can still change them afterwards.'
        }
        confirmLabel="Publish"
        loading={working}
        onConfirm={publish}
        onCancel={() => setPublishing(false)}
      />
    </div>
  );
}

// Adds a course's exam, or moves one (day, time, length)
function ExamDialog({ open, exam, termId, kind, defaultDuration, published, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setError(null);
      setForm(exam
        ? { date: exam.date, startTime: exam.startTime, durationMinutes: exam.durationMinutes }
        : { courseCode: '', date: '', startTime: '09:00', durationMinutes: defaultDuration ?? '' });
    }
  }
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  async function save() {
    setSaving(true);
    setError(null);
    const body = { date: form.date, startTime: form.startTime, durationMinutes: Number(form.durationMinutes) };
    try {
      const { data: saved } = exam ? await api.patch(`/exams/${exam.id}`, body) : await api.post('/exams', { ...body, termId, kind, courseCode: form.courseCode });
      toast.success(`${exam ? `${exam.courseCode} moved` : `${form.courseCode.toUpperCase()} added`}.${effectsText(saved.effects)}`);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const ready = form.date && form.startTime && form.durationMinutes && (exam || form.courseCode?.trim());
  return (
    <Dialog
      open={open}
      title={exam ? `Move the ${exam.courseCode} ${KIND_LABEL[kind].toLowerCase()}` : `Add a ${KIND_LABEL[kind].toLowerCase()}`}
      description={exam ? 'The clash report updates once it is saved.' : 'The course must be offered in this term.'}
      submitLabel={exam ? 'Save' : 'Add exam'}
      onSubmit={save}
      submitting={saving}
      submitDisabled={!ready}
      onClose={onClose}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <p className="text-footnote text-secondary">An exam can’t be at the same time as another exam of the same major and semester.</p>
      {published && <Notice tone="warning">This schedule is published: the course’s students are told about the change, and clash cases update.</Notice>}
      {!exam && (
        <Field label="Course code">
          <Input value={form.courseCode ?? ''} onChange={set('courseCode')} placeholder="CSEN 301" autoFocus />
        </Field>
      )}
      <div className="exam-form-row">
        <Field label="Day">
          <Input type="date" value={form.date ?? ''} onChange={set('date')} />
        </Field>
        <Field label="Starts at">
          <Input type="time" value={form.startTime ?? ''} onChange={set('startTime')} step={900} />
        </Field>
        <Field label="Length (minutes)" hint={`Usually ${defaultDuration}`}>
          <Input type="number" min={30} max={360} step={30} value={form.durationMinutes ?? ''} onChange={set('durationMinutes')} />
        </Field>
      </div>
    </Dialog>
  );
}

// Swaps two exams' times. The check runs for every major and every registered student first; the
// swap is allowed only when it creates no new clash and moves no arranged alternate midterm onto a
// busy day.
function SwapDialog({ first, exams, onClose, onSwapped }) {
  const toast = useToast();
  const [secondId, setSecondId] = useState('');
  const [lastFirst, setLastFirst] = useState(null);
  const [saving, setSaving] = useState(false);
  if (first !== lastFirst) {
    setLastFirst(first);
    setSecondId('');
  }
  const check = useLoad(
    () => (first && secondId ? api.get('/exams/swap-check', { firstId: first.id, secondId }).then((r) => r.data) : null),
    [first?.id, secondId]
  );
  const result = check.data;

  async function swap() {
    setSaving(true);
    try {
      const { data: swapped } = await api.post('/exams/swap', { firstId: first.id, secondId });
      toast.success(`${first.courseCode} and ${result.second.courseCode} swapped.${effectsText(swapped.effects)}`);
      onSwapped();
    } catch (err) {
      toast.error(err.details.length ? `${err.message}: ${err.details.join('; ')}` : err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={Boolean(first)}
      wide
      title={`Swap ${first?.courseCode} with another exam`}
      description="The two exams exchange days and times, for every major and every student who takes them."
      submitLabel="Swap"
      onSubmit={swap}
      submitting={saving}
      submitDisabled={!result?.allowed || check.loading}
      onClose={onClose}
    >
      <Field label="Swap with">
        <Select value={secondId} onChange={(e) => setSecondId(e.target.value)}>
          <option value="">Choose an exam</option>
          {exams.filter((e) => e.id !== first?.id).map((e) => (
            <option key={e.id} value={e.id}>{e.courseCode} · {formatDay(e.date, true)} · {examTime(e)}</option>
          ))}
        </Select>
      </Field>
      {check.error && <Notice tone="danger">{check.error.message}</Notice>}
      {check.loading && secondId && <Skeleton width="100%" height="6rem" />}
      {result && !check.loading && <SwapResult result={result} />}
    </Dialog>
  );
}

function SwapResult({ result }) {
  const { first, second, created, fixed, arrangementConflicts } = result;
  const problems = [
    ...created.cohort.map((c) => `${c.major} semester ${c.semester} would have ${examList(c.exams)} at the same time`),
    ...created.student.map((c) => `${c.student?.fullName} (${c.student?.studentId}) would have ${examList(c.exams)} at the same time`),
    ...arrangementConflicts.map((a) => `${a.student?.fullName}'s alternate ${a.courseCode} midterm would fall on ${formatDay(a.day)} with ${a.with.join(', ')}`),
  ];
  return (
    <div className="exam-swap-result">
      <ul className="exam-swap-moves">
        {[first, second].map((e) => (
          <li key={e.id}>
            <strong>{e.courseCode}</strong>: {formatDay(e.date)} {time12(e.startTime)} → <strong>{formatDay(e.newDate)} {time12(e.newStartTime)}</strong>
          </li>
        ))}
      </ul>
      <p className="text-footnote text-secondary">
        Affects {result.affectedStudents} registered student{result.affectedStudents === 1 ? '' : 's'}
        {result.affectedCohorts.length ? ` and ${result.affectedCohorts.join(', ')}` : ''}.
      </p>
      {result.allowed ? (
        <Notice tone="success" title="This swap is safe">
          It creates no new clash.
          {fixed.cohort + fixed.student.length > 0 && ` It solves ${fixed.cohort ? `${fixed.cohort} major clash${fixed.cohort === 1 ? '' : 'es'}` : ''}${fixed.cohort && fixed.student.length ? ' and ' : ''}${fixed.student.length ? `the clash of ${fixed.student.map((c) => c.student?.fullName).join(', ')}` : ''}.`}
        </Notice>
      ) : (
        <Notice tone="danger" title="This swap is not allowed">
          <ul className="exam-problems">
            {problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </Notice>
      )}
    </div>
  );
}

// What a change to a published schedule did, for the confirmation ('' before publishing)
function effectsText(effects) {
  if (!effects) return '';
  const parts = [`${effects.studentsTold} student${effects.studentsTold === 1 ? '' : 's'} told`];
  if (effects.casesOpened) parts.push(`${effects.casesOpened} clash${effects.casesOpened === 1 ? '' : 'es'} opened`);
  if (effects.casesReopened) parts.push(`${effects.casesReopened} reopened`);
  if (effects.casesResolved) parts.push(`${effects.casesResolved} resolved`);
  if (effects.arrangementsUpdated) parts.push(`${effects.arrangementsUpdated} arrangement${effects.arrangementsUpdated === 1 ? '' : 's'} moved`);
  return ` ${parts.join(', ')}.`;
}
