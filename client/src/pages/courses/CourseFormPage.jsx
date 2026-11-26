// Reqs 18 and 20: create a course, or edit one (the same form, prefilled). Credit hours are never
// typed: they are the sum of the hours, shown live. The server owns the rules.
// Laid out like the New offering form: the step bar on top and one step on screen at a time (Back /
// Next move between them, a click on the bar opens a step); a step turns into a check when filled in,
// red when the server rejected it, and a summary of the course sits next to the buttons.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { splitServerErrors } from '../../lib/forms.js';
import { useLoad } from '../../hooks/useLoad.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { Button, Dialog, Field, Icon, Input, Notice, Panel, Select, Skeleton, useToast } from '../../components/ui';
import { FormStep, FormStepper } from '../../components/ui/FormStepper.jsx';
import {
  COURSE_TYPES, EMPTY_COURSE, FIELD_KEYS, HOURS, MAJORS, SEASONS, SEMESTERS, changedBody, creditHoursOf, normalizeCode, toBody, toFormValues,
} from './courseFields.js';
import './courses.css';
// A new course's unfinished form is kept as a draft in this browser (leaving the page doesn't lose it)
import { draftTimeText, useDraftAutosave, useFormDraft } from '../../hooks/useFormDraft.js';

// The form's steps, in order: which fields each holds (for the server's errors) and when it is filled in
const STEPS = [
  { id: 'course', title: 'Course', hint: 'How the course is named in the catalogue.', fields: ['code', 'name', 'courseType', 'faculty'] },
  { id: 'hours', title: 'Weekly hours', hint: '2 hours make one weekly meeting.', fields: ['lectureHours', 'tutorialHours', 'labHours'] },
  { id: 'majors', title: 'Majors', hint: 'Each major that takes it, with its recommended semester.', fields: ['recommendedFor'] },
  { id: 'seasons', title: 'Offered in', hint: 'Winter or Spring (humanities can be both). Summer is for retakes.', fields: ['offeringSeasons'] },
  { id: 'prereqs', title: 'Prerequisites', hint: 'Courses a student must pass first.', fields: ['prerequisites'], optional: true },
];

// Is a step filled in? (Only a guide for the step bar: the server still checks everything.)
function stepDone(id, values) {
  const listed = Object.values(values.recommended).filter((r) => r.listed);
  switch (id) {
    case 'course':
      return Boolean(values.code.trim() && values.name.trim() && values.faculty.trim());
    case 'hours':
      return creditHoursOf(values) > 0;
    case 'majors':
      // every ticked major needs its recommended semester (this form asks for it for every course type)
      return listed.length > 0 && listed.every((r) => r.semester);
    case 'seasons':
      return Object.values(values.seasons).some(Boolean);
    default:
      return values.prerequisites.length > 0;
  }
}

// What a typed code will be saved as, when that differs from what was typed: a 5th letter is the
// variant and stays lowercase (CHEMp 102), so "David 900" is saved as "DAVId 900"
function codeHint(typed) {
  const saved = normalizeCode(typed);
  if (!typed.trim() || saved === typed.trim()) return undefined;
  const variant = /^[A-Za-z]{5}\s*\d/.test(typed.trim());
  return `Saved as ${saved}${variant ? ': with 5 letters, the 5th is a variant letter and stays lowercase (like CHEMp 102)' : ''}`;
}

const SEASON_HINTS = { Winter: 'Odd semesters (1, 3, 5…)', Spring: 'Even semesters (2, 4, 6…)', Summer: 'Retakes' };
const meetingsText = (hours) => {
  const n = Math.ceil((Number(hours) || 0) / 2);
  return n ? `${n} meeting${n === 1 ? '' : 's'} a week` : 'None';
};

export function CourseFormPage() {
  const { id } = useParams();
  return <CourseForm id={id} />;
}

// Editing a course from its page: the same steps in a dialog (each step a tab of the step bar), saved
// from the dialog's footer. onSaved(course) runs after a save; hours changes still go on to Adjust.
export function CourseEditDialog({ id, onClose, onSaved }) {
  return <CourseForm id={id} inDialog onClose={onClose} onSaved={onSaved} />;
}

// The form itself: a page (new course, or /edit) or the body of the edit dialog
function CourseForm({ id, inDialog = false, onClose, onSaved }) {
  const editing = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error: loadError } = useLoad(
    () =>
      Promise.all([api.get('/courses'), editing ? api.get(`/courses/${id}`) : null]).then(([all, one]) => ({
        catalogue: all.courses,
        original: one ? toFormValues(one.course) : null,
      })),
    [id]
  );
  const original = data?.original;
  const catalogue = data?.catalogue ?? [];

  // New course: start from the draft left last time, if any (an edit always starts from the saved course)
  const draft = useFormDraft('new-course');
  const restored = !editing && draft.initial?.values ? draft.initial.values : null;
  const [values, setValues] = useState(() => (restored ? { ...EMPTY_COURSE, ...restored } : EMPTY_COURSE));
  const [errors, setErrors] = useState({ byField: {}, general: [] });
  const [saving, setSaving] = useState(false);
  // One step on screen at a time, like the New offering form (the step bar and Back / Next move between them)
  const [stepIndex, setStepIndex] = useState(0);
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  // Keep the new course's form as a draft while it's being filled in (not while it's still empty)
  const pristine = JSON.stringify(values) === JSON.stringify(EMPTY_COURSE);
  useDraftAutosave(draft, { values }, { skip: editing || pristine });
  const discardDraft = () => {
    draft.clear();
    setValues(EMPTY_COURSE);
    setErrors({ byField: {}, general: [] });
    setShowRestored(false);
  };

  useEffect(() => {
    if (original) setValues(original);
  }, [original]);

  const changes = original ? changedBody(values, original) : toBody(values);
  const nothingChanged = editing && Object.keys(changes).length === 0;
  const err = (key) => errors.byField[key];

  const set = (key) => (event) => setValues((v) => ({ ...v, [key]: event.target.value }));
  const setMajor = (major, change) =>
    setValues((v) => ({ ...v, recommended: { ...v.recommended, [major]: { ...v.recommended[major], ...change } } }));
  // Winter or Spring, not both (humanities courses may run in both); Summer goes with either
  const toggleSeason = (season) =>
    setValues((v) => {
      const seasons = { ...v.seasons, [season]: !v.seasons[season] };
      const other = { Winter: 'Spring', Spring: 'Winter' }[season];
      if (v.courseType !== 'huma' && other && seasons[season]) seasons[other] = false;
      return { ...v, seasons };
    });
  const addPrerequisite = (code) => code && setValues((v) => ({ ...v, prerequisites: [...v.prerequisites, code] }));
  const removePrerequisite = (code) => setValues((v) => ({ ...v, prerequisites: v.prerequisites.filter((c) => c !== code) }));

  const available = catalogue.filter((c) => c._id !== id && !values.prerequisites.includes(c.code));
  const nameOf = (code) => catalogue.find((c) => c.code === code)?.name ?? '';

  async function submit(event) {
    event?.preventDefault?.(); // the dialog's footer calls it without an event
    // Enter before the last step goes to the next one (when this one is filled in); an edit saves
    if (!editing && stepIndex < STEPS.length - 1) {
      if (stateOf(STEPS[stepIndex].id).done || STEPS[stepIndex].optional) goTo(stepIndex + 1);
      return;
    }
    // Every ticked major needs its recommended semester (checked here before sending; on an edit only
    // when the majors are changed, so an older course without one can still be edited otherwise)
    const noSemester = MAJORS.filter((m) => values.recommended[m].listed && !values.recommended[m].semester);
    if (noSemester.length && (!editing || 'recommendedFor' in changes)) {
      setErrors({ byField: { recommendedFor: `Choose the recommended semester for ${noSemester.join(' and ')}` }, general: [] });
      goTo(STEPS.findIndex((s) => s.id === 'majors'));
      return;
    }
    setSaving(true);
    setErrors({ byField: {}, general: [] });
    try {
      if (editing) {
        // New hours may only be saved once the course's offerings have the meetings they call for:
        // the offerings are adjusted first, one by one, and the Adjust screen saves this change last
        const hours = Object.fromEntries(HOURS.map(([k]) => k).filter((k) => k in changes).map((k) => [k, changes[k]]));
        if (Object.keys(hours).length) {
          const { offeringsToAdjust: queue } = await api.get(`/courses/${id}/offerings-to-adjust`, hours);
          if (queue.length) {
            navigate(`/admin/offerings/${queue[0].offeringId}/adjust`, {
              replace: true,
              state: { queue, returnTo: `/admin/courses/${id}`, pending: { courseId: id, code: values.code, changes, hours } },
            });
            return;
          }
        }
        const { course } = await api.patch(`/courses/${id}`, changes);
        toast.success(`${course.code} saved`);
        if (inDialog) onSaved?.(course);
        else navigate(`/admin/courses/${course._id}`, { replace: true });
      } else {
        const { course } = await api.post('/courses', toBody(values));
        draft.clear(); // created: the draft isn't needed any more
        toast.success(`${course.code} added to the catalogue`);
        navigate(`/admin/courses/${course._id}`, { replace: true });
      }
    } catch (e) {
      const split = splitServerErrors(e.message, FIELD_KEYS);
      setErrors(split);
      // open the first step the server found a problem in (a general error stays on this step)
      const failedStep = STEPS.findIndex((step) => step.fields.some((f) => split.byField[f]));
      if (failedStep >= 0) setStepIndex(failedStep);
      if (!inDialog) window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  const back = editing
    ? { to: `/admin/courses/${id}`, label: original?.code ?? 'Course' }
    : { to: '/admin/courses', label: 'Course catalogue' };

  if (loadError && inDialog) {
    return (
      <Dialog open title="Edit course" onClose={onClose} cancelLabel="Close">
        <Notice tone="danger" title="Couldn’t load this course">
          {loadError.message}
        </Notice>
      </Dialog>
    );
  }
  if (loadError) {
    return (
      <>
        <PageHeader title="Course" back={back} />
        <Notice tone="danger" title="Couldn’t load this course">
          {loadError.message}
        </Notice>
      </>
    );
  }
  const ready = !editing || original;

  // Each step's state for the step bar and the badges
  const stepState = STEPS.map((step) => ({
    ...step,
    done: stepDone(step.id, values),
    failed: step.fields.some((f) => errors.byField[f]),
  }));
  const stateOf = (id) => stepState.find((s) => s.id === id);
  const shown = STEPS[stepIndex].id;
  const lastStep = stepIndex === STEPS.length - 1;
  const canGoOn = stateOf(shown).done || STEPS[stepIndex].optional;
  const goTo = (index) => {
    setStepIndex(index);
    if (!inDialog) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // The course as it will be saved, for the summary next to the save button
  const body = toBody(values);
  const summary = [
    body.code || 'No code yet',
    body.name || 'no name yet',
    `${creditHoursOf(values)} credit hours`,
    body.recommendedFor.map((r) => (r.semester ? `${r.major} sem ${r.semester}` : r.major)).join(', ') || 'no major yet',
    body.offeringSeasons.join(' + ') || 'no season yet',
  ];

  // The server's general errors and the step on screen (the same in the page and in the dialog)
  const errorsAndStep = (
    <>
          {errors.general.length > 0 && (
            <div className="form-errors">
              <Notice tone="danger" title="The course couldn’t be saved">
                <ul>
                  {errors.general.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}

          {shown === 'course' && (
          <FormStep
            id="course-step-course"
            number={1}
            title={STEPS[0].title}
            hint={STEPS[0].hint}
            optional={STEPS[0].optional}
            done={stateOf('course').done}
            failed={stateOf('course').failed}
          >
            <div className="form-fields">
              {!ready ? (
                <Skeleton width="100%" height="2.5rem" />
              ) : (
                <>
                  <Field
                    label="Code"
                    error={err('code')}
                    hint={codeHint(values.code)}
                  >
                    <Input value={values.code} onChange={set('code')} autoCapitalize="characters" placeholder="e.g. CSEN 102" required />
                  </Field>
                  <Field label="Name" error={err('name')}>
                    <Input value={values.name} onChange={set('name')} placeholder="e.g. Introduction to Computer Science" required />
                  </Field>
                  <Field label="Type" error={err('courseType')}>
                    <Select value={values.courseType} onChange={set('courseType')}>
                      {COURSE_TYPES.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Faculty" error={err('faculty')}>
                    <Input value={values.faculty} onChange={set('faculty')} required />
                  </Field>
                </>
              )}
            </div>
          </FormStep>
          )}

          {shown === 'hours' && (
          <FormStep
            id="course-step-hours"
            number={2}
            title={STEPS[1].title}
            hint={STEPS[1].hint}
            optional={STEPS[1].optional}
            done={stateOf('hours').done}
            failed={stateOf('hours').failed}
          >
            <div className="course-hours-grid">
              {HOURS.map(([key, label]) => (
                <div key={key} className="course-hours-box">
                  <Field label={`${label} hours`} error={err(key)}>
                    <Input type="number" min="0" max="12" step="1" inputMode="numeric" value={values[key]} onChange={set(key)} required />
                  </Field>
                  <span className="course-hours-meetings text-footnote text-secondary">{meetingsText(values[key])}</span>
                </div>
              ))}
              <div className="course-credit" aria-live="polite">
                <span className="field-label">Credit hours</span>
                <output className="course-credit-value tabular">{creditHoursOf(values)}</output>
                <span className="text-footnote text-secondary">Lecture + tutorial + lab</span>
              </div>
            </div>
          </FormStep>
          )}

          {shown === 'majors' && (
          <FormStep
            id="course-step-majors"
            number={3}
            title={STEPS[2].title}
            hint={STEPS[2].hint}
            optional={STEPS[2].optional}
            done={stateOf('majors').done}
            failed={stateOf('majors').failed}
          >
            <div className="course-option-grid">
              {MAJORS.map((major) => {
                const entry = values.recommended[major];
                return (
                  <div key={major} className={`course-option${entry.listed ? ' is-on' : ''}`}>
                    <label className="course-option-toggle">
                      <input type="checkbox" checked={entry.listed} onChange={(e) => setMajor(major, { listed: e.target.checked })} />
                      <span className="course-option-tick" aria-hidden="true">
                        {entry.listed && <Icon name="check" size={14} />}
                      </span>
                      <span className="course-option-title">{major}</span>
                    </label>
                    {/* recommendedFor[].semester: when this major normally takes the course (required) */}
                    <Select
                      aria-label={`${major} recommended semester`}
                      value={entry.semester}
                      onChange={(e) => setMajor(major, { semester: e.target.value })}
                      disabled={!entry.listed}
                      aria-invalid={entry.listed && !entry.semester && err('recommendedFor') ? true : undefined}
                    >
                      <option value="" disabled>
                        Recommended semester
                      </option>
                      {SEMESTERS.map((n) => (
                        <option key={n} value={n}>
                          Semester {n}
                        </option>
                      ))}
                    </Select>
                  </div>
                );
              })}
              {err('recommendedFor') && <p className="field-error course-option-error">{err('recommendedFor')}</p>}
            </div>
          </FormStep>
          )}

          {shown === 'seasons' && (
          <FormStep
            id="course-step-seasons"
            number={4}
            title={STEPS[3].title}
            hint={STEPS[3].hint}
            optional={STEPS[3].optional}
            done={stateOf('seasons').done}
            failed={stateOf('seasons').failed}
          >
            <div className="course-option-grid">
              {SEASONS.map((s) => (
                <label key={s} className={`course-option course-option-toggle${values.seasons[s] ? ' is-on' : ''}`}>
                  <input type="checkbox" checked={values.seasons[s]} onChange={() => toggleSeason(s)} />
                  <span className="course-option-tick" aria-hidden="true">
                    {values.seasons[s] && <Icon name="check" size={14} />}
                  </span>
                  <span>
                    <span className="course-option-title">{s}</span>
                    <span className="course-option-hint text-footnote text-secondary">{SEASON_HINTS[s]}</span>
                  </span>
                </label>
              ))}
              {err('offeringSeasons') && <p className="field-error course-option-error">{err('offeringSeasons')}</p>}
            </div>
          </FormStep>
          )}

          {shown === 'prereqs' && (
          <FormStep
            id="course-step-prereqs"
            number={5}
            title={STEPS[4].title}
            hint={STEPS[4].hint}
            optional={STEPS[4].optional}
            done={stateOf('prereqs').done}
            failed={stateOf('prereqs').failed}
          >
            <div className="form-fields">
              {values.prerequisites.length > 0 && (
                <div className="chip-group is-wide">
                  {values.prerequisites.map((code) => (
                    <button key={code} type="button" className="chip is-on" onClick={() => removePrerequisite(code)} aria-label={`Remove ${code}`}>
                      <strong className="tabular">{code}</strong> {nameOf(code)}
                      <Icon name="close" size={14} />
                    </button>
                  ))}
                </div>
              )}
              <Field label="Add a prerequisite" error={err('prerequisites')}>
                <Select value="" onChange={(e) => addPrerequisite(e.target.value)}>
                  <option value="">{available.length ? 'Choose a course…' : 'No other course to add'}</option>
                  {available.map((c) => (
                    <option key={c._id} value={c.code}>
                      {c.code} {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </FormStep>
          )}

    </>
  );
  const summaryLine = (
    <p className="course-summary text-footnote" aria-live="polite">
      {summary.map((part, i) => (
        <span key={i} className={i === 0 ? 'course-summary-code tabular' : undefined}>
          {part}
        </span>
      ))}
    </p>
  );

  if (inDialog) {
    return (
      <Dialog
        open
        wide
        title={`Edit ${original?.code ?? 'course'}`}
        description="Only the fields you change are saved. Click a step to open it."
        onClose={onClose}
        submitLabel={nothingChanged ? 'No changes yet' : 'Save changes'}
        onSubmit={submit}
        submitting={saving}
        submitDisabled={nothingChanged || !ready}
      >
        <div className="course-form-dialog">
          <FormStepper steps={stepState} idPrefix="course-step" label="Course form steps" current={stepIndex} onSelect={goTo} />
          {errorsAndStep}
          {summaryLine}
        </div>
      </Dialog>
    );
  }

  return (
    <>
      <PageHeader
        title={editing ? `Edit ${original?.code ?? 'course'}` : 'New course'}
        subtitle={editing ? 'Only the fields you change are saved.' : 'Add a course to the catalogue. Offerings are created from it later.'}
        back={back}
      />
      {/* The unfinished form from last time was restored */}
      {showRestored && (
        <div className="draft-restored" role="status">
          <span>
            <strong>Draft restored</strong> from {draftTimeText(draft.restoredAt)}. Carry on where you left off.
          </span>
          <Button size="sm" variant="secondary" onClick={discardDraft}>
            Discard draft
          </Button>
        </div>
      )}
      {/* The same step bar as the New offering form; a click opens that step */}
      <FormStepper steps={stepState} idPrefix="course-step" label="Course form steps" current={stepIndex} onSelect={goTo} />

      <form onSubmit={submit} noValidate>
        <Panel padded={false}>
          {errorsAndStep}

          <div className="form-actions course-actions">
            {/* The course as it will be saved */}
            {summaryLine}
            {nothingChanged && <span className="form-actions-note text-footnote text-secondary">No changes yet</span>}
            {!editing && draft.savedAt && !pristine && (
              <span className="draft-saved text-footnote" aria-live="polite">
                <Icon name="check" size={13} /> Draft saved {draftTimeText(draft.savedAt)}
              </span>
            )}
            <Button variant="secondary" onClick={() => navigate(back.to, { replace: true })}>
              Cancel
            </Button>
            {stepIndex > 0 && (
              <Button variant="secondary" icon="chevron-left" onClick={() => goTo(stepIndex - 1)}>
                Back
              </Button>
            )}
            {!lastStep && (
              <Button variant={editing ? 'secondary' : 'primary'} onClick={() => goTo(stepIndex + 1)} disabled={!canGoOn}>
                Next: {STEPS[stepIndex + 1].title}
              </Button>
            )}
            {/* a new course is created from the last step; an edit can be saved from any step */}
            {(editing || lastStep) && (
              <Button type="submit" variant="success" loading={saving} disabled={nothingChanged || !ready}>
                {editing ? 'Save changes' : 'Create course'}
              </Button>
            )}
          </div>
        </Panel>
      </form>
    </>
  );
}
