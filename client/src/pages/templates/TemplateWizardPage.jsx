// Reqs 28-29: build a schedule template step by step, in the order the Coordinator works:
//   1 Lecture group       term, major, semester and the lecture group number (L1, L2, ...)
//   2 Lecture slots       the lectures the group shares       -> creates the lecture group
//   3 Tutorial group      the tutorial group number (T1, T2, ...)
//   4 Tutorial & lab slots the rest of the week               -> creates the tutorial group (Draft)
//   5 Done                publish it from Schedule templates, or add another tutorial group
//   /templates/new?termId&major&semester        starts at step 1
//   /templates/new?termId&lectureGroupId        adds a tutorial group to an existing lecture group (step 3)
// The week on the side shows the timetable as it is picked. Published offerings' slots only
// (the Administrator's courses and offerings come first).
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../hooks/useLoad.js';
import { useQueryState } from '../../hooks/useQueryState.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import { TermSelect, useTerms } from '../../components/schedule/TermSelect.jsx';
import { WeeklySchedule } from '../../components/schedule/WeeklySchedule.jsx';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, ConfirmDialog, Field, Input, Notice, Panel, Select, useToast } from '../../components/ui';
import { MAJORS, SEMESTERS } from './TemplatesPage.jsx';
import { SlotPicker } from './SlotPicker.jsx';
import { FormStepper } from '../../components/ui/FormStepper.jsx';
import './templates.css';

const STEPS = ['Lecture group', 'Lecture slots', 'Tutorial group', 'Tutorial & lab slots', 'Done'];
const nextNumber = (numbers) => String(Math.max(0, ...numbers) + 1);

export function TemplateWizardPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [query] = useQueryState();
  const { termId } = query;
  const { data: terms } = useTerms();
  const { data: templates, reload: reloadTemplates } = useLoad(
    () => (termId ? api.get('/lecture-groups', { termId }) : null),
    [termId]
  );
  const lectureGroups = templates?.lectureGroups ?? [];

  // Step 1-2: the lecture group (or the existing one a tutorial group is added to)
  const [step, setStep] = useState(query.lectureGroupId ? 2 : 0);
  const [major, setMajor] = useState(query.major ?? 'CSEN');
  const [semester, setSemester] = useState(query.semester ?? '1');
  const [lectureNum, setLectureNum] = useState('');
  const [lecturePicked, setLecturePicked] = useState([]);
  const [lectureGroupId, setLectureGroupId] = useState(query.lectureGroupId ?? null);
  // Step 3-4: the tutorial group
  const [tutorialNum, setTutorialNum] = useState('');
  const [tutorialPicked, setTutorialPicked] = useState([]);
  const [created, setCreated] = useState(null); // the tutorial group just created
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDraft, setConfirmDraft] = useState(false);

  const lectureGroup = lectureGroups.find((g) => String(g.lectureGroupId) === String(lectureGroupId)) ?? null;
  const scope = lectureGroup ? { major: lectureGroup.major, semester: lectureGroup.semester } : { major, semester: Number(semester) };

  // Suggested numbers: the next free lecture group of this major and semester, the next tutorial group of it
  const usedLectureNums = lectureGroups
    .filter((g) => g.major === scope.major && g.semester === scope.semester)
    .map((g) => g.lectureGroupNum);
  useEffect(() => {
    if (!lectureGroupId && templates) setLectureNum(nextNumber(usedLectureNums));
  }, [templates, major, semester]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (lectureGroup && !created) setTutorialNum(nextNumber(lectureGroup.tutorialGroups.map((t) => t.tutorialNum)));
  }, [lectureGroup, created]);

  const { data: available, loading: slotsLoading, reload: reloadSlots } = useLoad(
    () => (termId ? api.get('/slots/available', { termId, ...scope }).then((d) => d.slots) : null),
    [termId, scope.major, scope.semester]
  );

  // A new group is only offered the slots no other group of this major and semester took
  // (L1's lectures are not offered to L2, L1/T1's tutorials not to L1/T2)
  const free = (available ?? []).filter((s) => !s.taken);
  // A tutorial group picks tutorials and labs: the ones of its lecture group, or not tied to one
  const tutorialChoices = free.filter(
    (s) => s.type !== 'Lecture' && (!lectureGroup || s.lectureGroup == null || s.lectureGroup === lectureGroup.lectureGroupNum)
  );
  // As many lecture groups as the course with the most lecture groups offers: 2 in the offerings -> no L3
  const lectureLimit = (() => {
    const byCourse = new Map();
    (available ?? []).filter((s) => s.type === 'Lecture').forEach((s) => byCourse.set(s.courseCode, new Set([...(byCourse.get(s.courseCode) ?? []), String(s.groupNumber)])));
    return Math.max(0, ...[...byCourse.values()].map((groups) => groups.size));
  })();
  // A lecture group past what the offerings have (L3 when they have 2), or one for which every lecture
  // is already used by the other lecture groups, has no lectures to pick. It is never offered the other
  // groups' lectures; it can only be saved as an empty draft until the Administrator adds its lecture
  // group to the course offerings
  const overLimit = Boolean(available) && lectureLimit > 0 && !lectureGroup && Number(lectureNum) > lectureLimit;
  const lectureChoices = overLimit ? [] : free.filter((s) => s.type === 'Lecture');
  const allLecturesUsed = !overLimit && !lectureGroup && lectureLimit > 0 && Boolean(available) && lectureChoices.length === 0;
  const draftOnly = overLimit || allLecturesUsed;
  const bySlotId = useMemo(() => new Map((available ?? []).map((s) => [String(s.slotId), s])), [available]);
  const lectureSlots = lectureGroup ? lectureGroup.slots : lecturePicked.map((id) => bySlotId.get(id)).filter(Boolean);
  const tutorialSlots = tutorialPicked.map((id) => bySlotId.get(id)).filter(Boolean);
  const week = step >= 2 ? [...lectureSlots, ...tutorialSlots] : lectureSlots;

  // Nothing to build from: the Administrator has not published offerings with these slots yet
  const slotsReady = Boolean(available) && !slotsLoading;
  const noLectureSlots = slotsReady && lectureChoices.length === 0 && !draftOnly;
  const noTutorialSlots = slotsReady && tutorialChoices.length === 0;

  const toggle = (setPicked) => (id) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const lectureTaken = usedLectureNums.includes(Number(lectureNum));
  const tutorialTaken = lectureGroup?.tutorialGroups.some((t) => t.tutorialNum === Number(tutorialNum));

  async function run(action) {
    setSaving(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }

  // Step 2 -> 3: create the lecture group with its lectures
  const createLectureGroup = () =>
    run(async () => {
      const { lectureGroup: lg } = await api.post('/lecture-groups', {
        termId,
        major,
        semester: Number(semester),
        lectureGroupNum: Number(lectureNum),
        slotIds: lecturePicked,
      });
      await reloadTemplates();
      reloadSlots();
      setLectureGroupId(String(lg.lectureGroupId));
      toast.success(`Lecture group L${lg.lectureGroupNum ?? lectureNum} created`);
      setStep(2);
    });

  // Step 1: no lectures left for this group: save it as an empty draft, then back to the templates
  const createDraftLectureGroup = () =>
    run(async () => {
      await api.post('/lecture-groups', { termId, major, semester: Number(semester), lectureGroupNum: Number(lectureNum), slotIds: [] });
      setConfirmDraft(false);
      toast.success(`L${lectureNum} saved as a draft without lectures. Ask the Administrator to add lecture group ${lectureNum} to the course offerings`);
      navigate(`/templates${termId ? `?termId=${termId}` : ''}`);
    });

  // Step 4 -> 5: create the tutorial group (a draft until it is published)
  const createTutorialGroup = () =>
    run(async () => {
      const { tutorialGroup } = await api.post('/tutorial-groups', {
        lectureGroupId,
        tutorialNum: Number(tutorialNum),
        slotIds: tutorialPicked,
      });
      await reloadTemplates();
      reloadSlots();
      setCreated({ ...tutorialGroup, label: `L${lectureGroup.lectureGroupNum}/T${tutorialNum}` });
      toast.success(`Tutorial group L${lectureGroup.lectureGroupNum}/T${tutorialNum} created`);
      setStep(4);
    });

  function addAnotherTutorialGroup() {
    setCreated(null);
    setTutorialPicked([]);
    setError('');
    setStep(2);
  }

  const back = { to: `/templates${termId ? `?termId=${termId}` : ''}`, label: 'Schedule templates' };
  const groupName = lectureGroup
    ? `L${lectureGroup.lectureGroupNum} · ${lectureGroup.major} semester ${lectureGroup.semester}`
    : `${major} semester ${semester}`;

  return (
    <>
      <PageHeader
        title={query.lectureGroupId ? 'New tutorial group' : 'Build a schedule template'}
        subtitle="Lectures first, then a tutorial group with its tutorials and labs. Publish it from Schedule templates when it is ready."
        back={back}
      />
      <div className="stack">
        {/* the same stepper as the New offering form. A passed step can be reopened only while nothing
            was created after it: before the lecture group exists (steps 1-2), or within the tutorial
            group's steps (3-4). Once a group is created, going back would edit a saved group. */}
        <FormStepper
          steps={STEPS.map((title, i) => ({ id: String(i), title, done: i < step }))}
          current={step}
          onSelect={(i) => {
            const samePhase = step <= 1 ? i <= 1 : step <= 3 ? i >= 2 : false;
            if (i < step && samePhase && !saving) setStep(i);
          }}
          label="Template steps"
        />
        {error && (
          <Notice tone="danger" title="Not saved">
            {error}
          </Notice>
        )}

        {/* Step 1: which lecture group */}
        {step === 0 && (
          <Panel title="1 · Lecture group" description="The lectures one major and semester share. Students of this major and semester join one of its tutorial groups.">
            <div className="stack-sm">
              <div className="form-fields">
                <TermSelect terms={terms} />
                <Field label="Major">
                  <Select value={major} onChange={(e) => setMajor(e.target.value)}>
                    {MAJORS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Semester">
                  <Select value={semester} onChange={(e) => setSemester(e.target.value)}>
                    {SEMESTERS.map((n) => (
                      <option key={n} value={n}>
                        Semester {n}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Lecture group number"
                  hint={
                    lectureTaken
                      ? `L${lectureNum} already exists for ${major} semester ${semester}`
                      : overLimit
                        ? `This will be L${lectureNum}, but the offerings have only ${lectureLimit} lecture group${lectureLimit === 1 ? '' : 's'}`
                        : `This will be L${lectureNum || '?'}`
                  }
                >
                  <Input type="number" min="1" inputMode="numeric" value={lectureNum} onChange={(e) => setLectureNum(e.target.value)} />
                </Field>
              </div>
              {usedLectureNums.length > 0 && (
                <p className="text-footnote text-secondary">
                  Already in this term for {major} semester {semester}:{' '}
                  {[...usedLectureNums].sort((a, b) => a - b).map((n) => `L${n}`).join(', ')}
                </p>
              )}
              {draftOnly && !lectureTaken && (
                <Notice tone="warning" title={`No lectures left for L${lectureNum}: ask the Administrator to add lecture group ${lectureNum}`}>
                  {overLimit
                    ? `The course offerings of ${major} semester ${semester} have only ${lectureLimit} lecture group${lectureLimit === 1 ? '' : 's'}, so L${lectureNum} has no lectures of its own.`
                    : `Every lecture of ${major} semester ${semester} is already used by ${[...usedLectureNums].sort((a, b) => a - b).map((n) => `L${n}`).join(', ')}.`}{' '}
                  You can save L{lectureNum} now as an <strong>empty draft</strong>; it cannot take students yet. Once the Administrator adds
                  lecture group {lectureNum} to the course offerings and publishes them, open L{lectureNum} with Edit to pick its lectures, then
                  add its tutorial groups.
                </Notice>
              )}
              {noLectureSlots && (
                <Notice tone="warning" title={`No course offerings for ${major} semester ${semester}`}>
                  There are no free published lecture slots for this major and semester in the chosen term (none are published, or the other lecture
                  groups already have them), so no lecture group can be created. The Administrator has to add and publish the
                  course offerings first.
                </Notice>
              )}
            </div>
            <div className="wizard-actions">
              {draftOnly ? (
                <Button variant="primary" onClick={() => setConfirmDraft(true)} disabled={!termId || !lectureNum || lectureTaken}>
                  Save L{lectureNum} as a draft
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon="chevron-right"
                  onClick={() => setStep(1)}
                  disabled={!termId || !lectureNum || lectureTaken || !slotsReady || noLectureSlots}
                >
                  Next: pick lectures
                </Button>
              )}
            </div>
            <ConfirmDialog
              open={confirmDraft}
              title={`Save L${lectureNum} as a draft without lectures?`}
              confirmLabel={`Save L${lectureNum} as a draft`}
              loading={saving}
              onConfirm={createDraftLectureGroup}
              onCancel={() => setConfirmDraft(false)}
              message={`There are no lectures for L${lectureNum} yet. You need to ask the Administrator to add lecture group ${lectureNum} to the ${major} semester ${semester} course offerings. Until then L${lectureNum} stays an empty draft and cannot take students.`}
            />
          </Panel>
        )}

        {/* Steps 2 and 4: pick slots beside the live week */}
        {(step === 1 || step === 3) && (
          <div className="builder wizard-builder">
            <Panel
              title={step === 1 ? '2 · Lecture slots' : '4 · Tutorial & lab slots'}
              description={
                step === 1
                  ? `Pick every lecture meeting of L${lectureNum} · ${groupName}.`
                  : `Pick each course’s tutorials and labs for L${lectureGroup?.lectureGroupNum}/T${tutorialNum}.`
              }
              padded={false}
              className="builder-slots"
            >
              <SlotPicker
                slots={available && (step === 1 ? lectureChoices : tutorialChoices)}
                picked={step === 1 ? lecturePicked : tutorialPicked}
                onToggle={toggle(step === 1 ? setLecturePicked : setTutorialPicked)}
              />
            </Panel>
            <Panel
              title="Week"
              description={step === 1 ? 'The lectures picked so far.' : 'The lecture group’s lectures plus the tutorials and labs picked.'}
            >
              <WeeklySchedule slots={week} emptyText="Pick slots to see the week." />
            </Panel>
            <div className="wizard-actions wizard-actions-wide">
              <span className="text-footnote text-secondary">
                {(step === 1 ? lecturePicked : tutorialPicked).length} slot
                {(step === 1 ? lecturePicked : tutorialPicked).length === 1 ? '' : 's'} picked
              </span>
              <Button icon="chevron-left" onClick={() => setStep(step - 1)} disabled={saving}>
                Back
              </Button>
              {step === 1 ? (
                <Button variant="success" onClick={createLectureGroup} loading={saving} disabled={!lecturePicked.length}>
                  Create lecture group L{lectureNum}
                </Button>
              ) : (
                <Button variant="success" onClick={createTutorialGroup} loading={saving} disabled={!tutorialPicked.length}>
                  Create L{lectureGroup?.lectureGroupNum}/T{tutorialNum}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Step 3: which tutorial group */}
        {step === 2 && (
          <Panel title="3 · Tutorial group" description="A complete timetable for the students: the lecture group’s lectures plus its own tutorials and labs.">
            {!lectureGroup ? (
              <p className="text-callout text-secondary">Loading the lecture group…</p>
            ) : (
              <div className="stack-sm">
                <p className="inline">
                  <Badge tone="success">L{lectureGroup.lectureGroupNum} created</Badge>
                  <span className="text-callout">
                    {lectureGroup.major} semester {lectureGroup.semester} · {new Set(lectureGroup.slots.map((s) => s.courseCode)).size} courses
                  </span>
                </p>
                <div className="form-fields">
                  <Field
                    label="Tutorial group number"
                    hint={tutorialTaken ? `T${tutorialNum} already exists under L${lectureGroup.lectureGroupNum}` : `This will be L${lectureGroup.lectureGroupNum}/T${tutorialNum || '?'}`}
                  >
                    <Input type="number" min="1" inputMode="numeric" value={tutorialNum} onChange={(e) => setTutorialNum(e.target.value)} />
                  </Field>
                </div>
                {lectureGroup.tutorialGroups.length > 0 && (
                  <p className="text-footnote text-secondary">
                    Already under L{lectureGroup.lectureGroupNum}: {lectureGroup.tutorialGroups.map((t) => t.group).join(', ')}
                  </p>
                )}
                {noTutorialSlots && (
                  <Notice tone="warning" title="No tutorial or lab slots">
                    There are no free published tutorial or lab slots for L{lectureGroup.lectureGroupNum} ({lectureGroup.major} semester{' '}
                    {lectureGroup.semester}): none are published, or the other tutorial groups already have them, so no tutorial group can be created. The Administrator has to add them to the course
                    offerings first.
                  </Notice>
                )}
              </div>
            )}
            <div className="wizard-actions">
              <Button to={back.to}>Finish later</Button>
              <Button
                variant="primary"
                icon="chevron-right"
                onClick={() => setStep(3)}
                disabled={!lectureGroup || !tutorialNum || tutorialTaken || !slotsReady || noTutorialSlots}
              >
                Next: pick tutorials and labs
              </Button>
            </div>
          </Panel>
        )}

        {/* Step 5: done */}
        {step === 4 && created && (
          <Panel title={`${created.label} is ready`}>
            <div className="stack-sm">
              <p className="text-callout">
                It is saved as a <strong>draft</strong>. Publish it from Schedule templates when it is ready; only published groups can
                take students.
              </p>
              <WeeklySchedule slots={week} />
            </div>
            <div className="wizard-actions">
              <Button icon="plus" onClick={addAnotherTutorialGroup}>
                Add another tutorial group to L{lectureGroup?.lectureGroupNum}
              </Button>
              <Button variant="primary" to={back.to}>
                Back to schedule templates
              </Button>
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}
