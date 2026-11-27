// Reqs 59-60: the bachelor project on a student's Overview. Everyone sees the eligibility (req 59);
// the student's Advisor or a Coordinator can add the project to the Winter or Spring draft (req 60)
// and then sees the bachelor semester: the courses taken with it (at most 2 core, 2 humanities),
// which are extra hours, and whether those hours are approved and active yet.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Badge, Button, Dialog, Icon, Notice, Panel, Skeleton, useToast } from '../../components/ui';
import { canBuildDraft } from './draftRules.js';
import './advising.css';

// student: the workspace's student; eligibility: req 59's bachelorEligibility (null while loading)
export function BachelorProjectPanel({ student, eligibility: b }) {
  const { user } = useSession();
  const canManage = canBuildDraft(user, student);
  const { data, error, reload } = useLoad(
    () => (canManage ? api.get(`/advising/students/${student.studentId}/bachelor-project`).then((d) => d.bachelorProject) : null),
    [student.studentId, canManage]
  );
  const [choosing, setChoosing] = useState(false);
  const semester = data?.bachelorSemester;
  const canAdd = canManage && data && data.eligible && !data.passedProject && !semester;

  return (
    <Panel
      title="Bachelor project"
      actions={
        semester ? (
          <Badge tone="accent">{semester.termName}</Badge>
        ) : (
          b && <Badge tone={b.eligible ? 'success' : 'neutral'}>{b.eligible ? 'Eligible' : 'Not yet eligible'}</Badge>
        )
      }
    >
      {!b ? (
        <Skeleton width="60%" />
      ) : (
        <div className="stack-sm">
          {b.eligible ? (
            !semester && <p className="text-callout">Every requirement for the bachelor project is met.</p>
          ) : (
            <EligibilityChecklist b={b} />
          )}
          {error && <Notice tone="danger">{error.message}</Notice>}
          {data?.passedProject && <p className="text-callout text-secondary">The student has already passed {data.projectCode}.</p>}
          {semester && <BachelorSemester semester={semester} limits={data.limits} />}
          {canAdd && (
            <div>
              <Button variant="primary" icon="plus" onClick={() => setChoosing(true)} data-testid="add-bachelor-project">
                Add to schedule
              </Button>
            </div>
          )}
        </div>
      )}
      {choosing && (
        <AddProjectDialog
          studentId={student.studentId}
          project={data}
          onClose={() => setChoosing(false)}
          onAdded={() => {
            setChoosing(false);
            reload();
          }}
        />
      )}
    </Panel>
  );
}

// Req 59, not eligible: the three requirements, each met or not, with the courses holding it back
const MAX_FAILED = 2;
function EligibilityChecklist({ b }) {
  const failed = b.failedCourses.length;
  const items = [
    {
      key: 'incomplete',
      title: 'Semester 1-6 courses completed',
      met: b.incompleteCourses.length === 0,
      detail: `${b.incompleteCourses.length} not passed yet (absent or never taken)`,
      courses: b.incompleteCourses,
    },
    {
      key: 'failed',
      title: `At most ${MAX_FAILED} failed courses`,
      met: failed <= MAX_FAILED,
      detail: failed ? `${failed} failed` : 'None failed',
      courses: b.failedCourses,
    },
    {
      key: 'english',
      title: 'English courses passed',
      met: b.missingEnglish.length === 0,
      detail: `${b.missingEnglish.length} still needed`,
      courses: b.missingEnglish,
    },
  ];
  return (
    <ul className="bachelor-reqs" aria-label="Bachelor project requirements">
      {items.map((item) => (
        <li key={item.key} className={`bachelor-req${item.met ? ' is-met' : ''}`}>
          <span className="bachelor-req-icon" aria-hidden="true">
            <Icon name={item.met ? 'check' : 'alert'} size={14} strokeWidth={2.5} />
          </span>
          <span className="stack-xs">
            <span className="bachelor-req-title">
              {item.title}
              <span className="visually-hidden">{item.met ? ': met' : ': not met'}</span>
            </span>
            {(!item.met || item.courses.length > 0) && <span className="text-footnote text-secondary">{item.detail}</span>}
            {!item.met && item.courses.length > 0 && <CourseChips courses={item.courses} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Course codes as chips (full name on hover); long lists show the first few and a "more" toggle
const CHIPS_SHOWN = 6;
function CourseChips({ courses }) {
  const [all, setAll] = useState(false);
  const shown = all ? courses : courses.slice(0, CHIPS_SHOWN);
  const hidden = courses.length - shown.length;
  return (
    <span className="course-chips">
      {shown.map((c) => (
        <span key={c.courseCode} className="course-chip tabular" title={c.courseName}>
          {c.courseCode}
        </span>
      ))}
      {(hidden > 0 || all) && courses.length > CHIPS_SHOWN && (
        <button type="button" className="course-chip-more" onClick={() => setAll((v) => !v)}>
          {all ? 'Show less' : `+${hidden} more`}
        </button>
      )}
    </span>
  );
}

// Req 60 from the draft screen: adds the project to this draft's term, when the student is eligible
// and the project is offered there. Hidden otherwise (and once the project is in a schedule).
export function AddBachelorProjectButton({ student, termId, courseCodes, onAdded }) {
  const { user } = useSession();
  const canManage = canBuildDraft(user, student);
  const { data, reload } = useLoad(
    () =>
      canManage && termId
        ? api.get(`/advising/students/${student.studentId}/bachelor-project`).then((d) => d.bachelorProject).catch(() => null)
        : null,
    [student.studentId, canManage, termId, courseCodes]
  );
  const [choosing, setChoosing] = useState(false);
  const season = data?.seasons.find((s) => s.termId === termId);
  const inDraft = data && courseCodes.split(',').includes(data.projectCode);
  // Already added (to this draft, or to the student's other bachelor term): the button stays, greyed
  // out, so the advisor sees the project is in
  if (data && data.eligible && !data.passedProject && (inDraft || data.bachelorSemester)) {
    return (
      <Button size="sm" icon="plus" disabled title="The bachelor project is already added" data-testid="draft-add-bachelor">
        Add bachelor project
      </Button>
    );
  }
  const show = data && data.eligible && !data.passedProject && season?.offered && season.editable;
  if (!show) return null;
  return (
    <>
      <Button size="sm" icon="plus" onClick={() => setChoosing(true)} data-testid="draft-add-bachelor">
        Add bachelor project
      </Button>
      {choosing && (
        <AddProjectDialog
          studentId={student.studentId}
          project={{ ...data, seasons: [season] }}
          onClose={() => setChoosing(false)}
          onAdded={() => {
            setChoosing(false);
            reload();
            onAdded();
          }}
        />
      )}
    </>
  );
}

// The bachelor semester once the project is in a draft
function BachelorSemester({ semester, limits }) {
  const [, setQuery] = useQueryState();
  const { hours } = semester;
  const others = [...semester.core, ...semester.huma, ...semester.notAllowed];
  const waiting = hours && hours.limit != null ? Math.max(hours.selected - hours.limit, 0) : 0;
  const row = (label, list, max) => (
    <li className="bachelor-row">
      <span className="bachelor-row-label">
        {label}
        <span className="tabular text-secondary"> {list.length} of {max}</span>
      </span>
      <span>{list.length ? list.map((c) => `${c.courseCode} ${c.courseName}`).join(', ') : <span className="text-secondary">None yet</span>}</span>
    </li>
  );

  return (
    <div className="stack-sm" data-testid="bachelor-semester">
      <p className="text-callout">
        <strong>{semester.project.courseCode}</strong> {semester.project.courseName} is in the {semester.termName} schedule ({semester.status}). This
        term allows the project’s {semester.project.creditHours} hours; the courses taken with it are extra hours, approved by a coordinator and
        paid by the student.
      </p>
      <ul className="bachelor-rows">
        {row('Core courses', semester.core, limits.core)}
        {row('Humanities', semester.huma, limits.huma)}
      </ul>
      {/* What can still go with the project (requests and the draft refuse anything over it) */}
      <p className="text-footnote text-secondary" data-testid="bachelor-room">
        {(() => {
          const core = Math.max(limits.core - semester.core.length, 0);
          const huma = Math.max(limits.huma - semester.huma.length, 0);
          return core || huma
            ? `Room left: ${core} core course${core === 1 ? '' : 's'} and ${huma} humanit${huma === 1 ? 'y' : 'ies'}, counting courses already requested as extra hours.`
            : 'No room left: the project already has 2 core courses and 2 humanities with it.';
        })()}
      </p>
      {semester.problems.map((p) => (
        <Notice key={p} tone="warning">
          {p}
        </Notice>
      ))}
      {hours && (
        <p className="text-footnote text-secondary">
          {hours.selected} hours selected · {hours.allowed} allowed + {hours.extra} active extra hours
          {waiting > 0 ? ` · ${waiting} hours wait for approved and paid extra hours` : ''}
        </p>
      )}
      <span className="inline">
        <Button size="sm" onClick={() => setQuery({ tab: 'schedule', termId: semester.termId })}>
          Open the {semester.season} draft
        </Button>
        <Button size="sm" variant="plain" onClick={() => setQuery({ tab: 'extra', termId: semester.termId })}>
          {others.length || waiting ? 'Extra-hours requests' : 'Request extra hours for its courses'}
        </Button>
      </span>
    </div>
  );
}

// Req 60: choose Winter or Spring; the project goes into that term's draft
function AddProjectDialog({ studentId, project, onClose, onAdded }) {
  const toast = useToast();
  // A term with no schedule yet is fine: its draft is created with the project in it
  const usable = (s) => s.termId && s.offered && (!s.hasDraft || s.editable);
  const [season, setSeason] = useState(project.seasons.find(usable)?.season ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const why = (s) => {
    if (!s.termId) return `No upcoming ${s.season} term`;
    if (!s.offered) return `${project.projectCode} is not offered in ${s.termName}`;
    if (!s.hasDraft) return 'A new draft is created with the project';
    if (s.draftStatus === 'Ready for Student Review') return 'Locked while awaiting student review: process it, then reopen it to change it';
    if (!s.editable) return `The schedule is ${s.draftStatus}: reopen it to change it`;
    return 'Draft schedule';
  };

  async function add() {
    setSaving(true);
    setError('');
    try {
      const { bachelorProject } = await api.post(`/advising/students/${studentId}/bachelor-project`, { season });
      toast.success(`${project.projectCode} added to the ${bachelorProject.bachelorSemester?.termName ?? season} schedule`);
      onAdded();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Add the bachelor project"
      description={`${
        project.seasons.length === 1
          ? `${project.projectCode} goes into the ${project.seasons[0].termName} draft.`
          : `Choose when the student takes ${project.projectCode}.`
      } With it they may take up to ${project.limits.core} core courses and ${project.limits.huma} humanities, as extra hours.`}
      onClose={onClose}
      submitLabel="Add to schedule"
      submitVariant="primary"
      onSubmit={add}
      submitting={saving}
      submitDisabled={!season}
    >
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="season-choices" role="radiogroup" aria-label="Season">
        {project.seasons.map((s) => (
          <label key={s.season} className={`season-choice${season === s.season ? ' is-on' : ''}${usable(s) ? '' : ' is-off'}`}>
            <input type="radio" name="season" value={s.season} checked={season === s.season} disabled={!usable(s)} onChange={() => setSeason(s.season)} />
            <span className="cell-two">
              <strong>{s.season}</strong>
              <span>{s.termName ? `${s.termName} · ${why(s)}` : why(s)}</span>
            </span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}
