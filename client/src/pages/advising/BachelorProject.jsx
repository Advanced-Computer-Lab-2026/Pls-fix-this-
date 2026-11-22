// Reqs 59-60: the bachelor project on a student's Overview. Everyone sees the eligibility (req 59);
// the student's Advisor or a Coordinator can add the project to the Winter or Spring draft (req 60)
// and then sees the bachelor semester: the courses taken with it (at most 2 core, 2 humanities),
// which are extra hours, and whether those hours are approved and active yet.
import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { useSession } from '../../session/SessionContext.jsx';
import { Badge, Button, Dialog, Notice, Panel, Skeleton, useToast } from '../../components/ui';
import { canBuildDraft } from './draftRules.js';
import './advising.css';

const codes = (list) => list.map((c) => c.courseCode ?? c.code).join(', ');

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
            <ul className="rows text-callout">
              {b.incompleteCourses.length > 0 && <li>Not completed: {codes(b.incompleteCourses)}</li>}
              {b.failedCourses.length > 0 && <li>Failed: {codes(b.failedCourses)}</li>}
              {b.missingEnglish.length > 0 && <li>English still needed: {codes(b.missingEnglish)}</li>}
            </ul>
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
  const usable = (s) => s.termId && s.offered && s.hasDraft && s.editable;
  const [season, setSeason] = useState(project.seasons.find(usable)?.season ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const why = (s) => {
    if (!s.termId) return `No upcoming ${s.season} term`;
    if (!s.offered) return `${project.projectCode} is not offered in ${s.termName}`;
    if (!s.hasDraft) return 'No draft yet: create it on the Draft schedule tab first';
    if (!s.editable) return `The schedule is ${s.draftStatus}`;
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
      description={`Choose when the student takes ${project.projectCode}. With it they may take up to ${project.limits.core} core courses and ${project.limits.huma} humanities, as extra hours.`}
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
