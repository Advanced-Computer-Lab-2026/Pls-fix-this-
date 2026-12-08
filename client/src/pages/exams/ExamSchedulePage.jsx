// Exam schedule: a term's midterms, finals and make-up finals, grouped by day in collapsible
// sections. The administrator adds, moves and removes exams, swaps two exams and publishes; changes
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
  Button, ConfirmDialog, DataTable, Dialog, EmptyState, Field, Icon, Input, Notice, Panel, Select, Skeleton, Tabs, Toolbar, useToast,
} from '../../components/ui';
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
  const [open, setOpen] = useState(() => new Set()); // the days shown open

  const published = data?.published;
  const exams = useMemo(() => data?.exams ?? [], [data]);
  const days = useMemo(() => {
    const byDay = new Map();
    for (const e of exams) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
    return [...byDay].map(([date, list]) => ({ date, exams: list }));
  }, [exams]);
  const toggle = (date) => setOpen((s) => {
    const next = new Set(s);
    if (next.has(date)) next.delete(date);
    else next.add(date);
    return next;
  });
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

  const columns = [
    { key: 'time', header: 'Time', render: (e) => <span className="cell-two"><span>{examTime(e)}</span><span className="text-secondary">{e.durationMinutes} min</span></span> },
    { key: 'course', header: 'Course', render: (e) => <span className="cell-two"><strong>{e.courseCode}</strong><span className="text-secondary">{e.courseName}</span></span> },
    { key: 'cohorts', header: 'Majors', wrap: true, render: (e) => (e.cohorts.length ? e.cohorts.map((c) => `${c.major} ${c.semester}`).join(', ') : '—') },
    { key: 'registered', header: 'Students', align: 'end', render: (e) => e.registeredStudents },
    {
      key: 'actions', header: '', action: true,
      render: (e) =>
        isAdmin && (
          <span className="exam-row-actions">
            <Button size="sm" onClick={() => setEditing({ exam: e })}>Move</Button>
            <Button size="sm" icon="swap" onClick={() => setSwapping(e)} disabled={exams.length < 2}>Swap</Button>
            <Button size="sm" variant="destructive" icon="trash" iconOnly label={`Remove ${e.courseCode}`} onClick={() => setRemoving(e)} />
          </span>
        ),
    },
  ];

  return (
    <>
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
      <Tabs tabs={KINDS} value={kind} onChange={(id) => setQuery({ kind: id })} />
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
        <div className="exam-days">
          {clashKind && report.data && (
            <Notice
              tone={clashCount ? 'warning' : 'success'}
              title={clashCount ? `${report.data.summary.students} student${report.data.summary.students === 1 ? ' has' : 's have'} two ${kind === 'final' ? 'finals' : 'midterms'} at the same time` : 'No student has two exams at the same time'}
              action={clashCount > 0 && <Button size="sm" to={`/exam-student-clashes?termId=${termId}&kind=${kind}`}>See student clashes</Button>}
            />
          )}
          <div className="exam-days-toolbar">
            <Button variant="plain" size="sm" onClick={() => setOpen(new Set(days.map((d) => d.date)))}>Expand all</Button>
            <Button variant="plain" size="sm" onClick={() => setOpen(new Set())}>Collapse all</Button>
          </div>
          {days.map((day) => (
            <section key={day.date} className={`exam-day${open.has(day.date) ? ' is-open' : ''}`}>
              <button type="button" className="exam-day-title" aria-expanded={open.has(day.date)} onClick={() => toggle(day.date)}>
                <Icon name="chevron-right" size={16} className="exam-day-chevron" />
                <span>{formatDay(day.date, true)}</span>
                <span className="exam-day-count">
                  {day.exams.length} exam{day.exams.length === 1 ? '' : 's'}: {day.exams.map((e) => e.courseCode).join(', ')}
                </span>
              </button>
              {open.has(day.date) && (
                <div className="exam-day-body">
                  <DataTable label={`${KIND_LABEL[kind]} exams on ${formatDay(day.date, true)}`} columns={columns} rows={day.exams} rowKey={(e) => e.id} />
                </div>
              )}
            </section>
          ))}
        </div>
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
            ? `Students see the schedule, and every advising student with a clash (${report.data?.studentClashes.filter((c) => c.student?.studentType === 'advising').length ?? 0} now) and their advisor are told to choose how to sit the clashing exams. You can still change it afterwards.`
            : 'Students see the make-up finals. You can still change them afterwards.'
        }
        confirmLabel="Publish"
        loading={working}
        onConfirm={publish}
        onCancel={() => setPublishing(false)}
      />
    </>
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
