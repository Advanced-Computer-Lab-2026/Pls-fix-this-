// Service: the Living plan. Reads the accepted graduation plan through graduation_plans.service
// (never its model, and never changes it), works out the recovery paths with the rules, and keeps
// the student's chosen path in its own model.
import PlanRecovery from './plan_recovery.model.js';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById } from '../users/users.service.js';
import {
  getAcceptedPlanForDriftCheck,
  getAcceptedPlanForRecovery,
  listStudentsWithAcceptedPlans,
} from '../graduation_plans/graduation_plans.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { calcAllowance } from '../advising/advising.rules.js';
import {
  choiceKey,
  driftNotifications,
  issueKey,
  picksOf,
  planRecovery,
  recoveryChoiceNotification,
  sameKeys,
  termKey,
  unreportedIssues,
} from './plan_recovery.rules.js';

// How many semesters after the current one an added term may reach
const ALLOWANCE_LOOKAHEAD = 12;

// Standard credit hours for every semester an added term may be in (req 59's allowance)
function allowanceTable(student) {
  const table = {};
  for (let semester = student.currentSemester; semester <= student.currentSemester + ALLOWANCE_LOOKAHEAD; semester++) {
    table[semester] = calcAllowance(semester, student.academicStanding);
  }
  return table;
}

async function studentIdOf(user) {
  const account = await findUserById(user.id);
  if (!account?.studentId) throw new NotFoundError('Student not found');
  return account.studentId;
}

// The saved choices for this accepted plan ([] when none, or when they were made for an older plan)
async function savedRecord(data) {
  const record = await PlanRecovery.findOne({ student: data.student._id }).lean();
  return record && String(record.graduationPlan) === String(data.plan.id) ? record : null;
}

// The whole response: the plan as accepted, what went off-plan, the options and the new path
// The saved path was acknowledged by the Advisor since the student last saved it
const acknowledgedAtOf = (record) =>
  record?.acknowledgedAt && record?.savedAt && record.acknowledgedAt >= record.savedAt ? record.acknowledgedAt : null;

function toRecoveryResponse(data, result, record, { editable, canAcknowledge = false }) {
  const savedAt = record?.savedAt ?? (record?.choices?.length ? record.updatedAt : null);
  const acknowledgedAt = acknowledgedAtOf(record);
  return {
    graduationPlanId: data.plan.id,
    acceptedAt: data.plan.acceptedAt,
    student: {
      studentId: data.student.studentId,
      fullName: data.student.fullName,
      major: data.student.major,
      currentSemester: data.student.currentSemester,
    },
    currentTerm: { ...data.current, name: `${data.current.season} ${data.current.academicYear}` },
    status: result.onTrack ? 'onTrack' : 'offTrack',
    issues: result.issues,
    original: result.original,
    projected: result.projected,
    // Which plan courses need which (to show what depends on what): { 'CSEN 702': ['CSEN 601'] }
    prerequisites: result.prerequisites,
    // When the student last saved a path for this plan (null: nothing chosen yet, recommended shown)
    // (records saved before savedAt existed: their last update, when they hold a path)
    savedAt,
    acknowledgedAt,
    canChoose: editable && !result.onTrack,
    canAcknowledge: canAcknowledge && Boolean(savedAt) && !acknowledgedAt && !result.onTrack,
  };
}

async function loadForStudent(user) {
  const data = await getAcceptedPlanForRecovery(user, await studentIdOf(user));
  if (!data) return { data: null, record: null };
  return { data, record: await savedRecord(data) };
}

// overrides: what-if changes to the data (e.g. a running-term course assumed failed)
const run = (data, choices, overrides = {}) =>
  planRecovery(
    {
      ...data,
      planTerms: data.plan.terms,
      currentSemester: data.student.currentSemester,
      academicStanding: data.student.academicStanding,
      allowanceBySemester: allowanceTable(data.student),
      ...overrides,
    },
    choices
  );

// The logged-in student's Living plan, using their saved choices; null without an accepted plan
export async function getMyRecovery(user) {
  const { data, record } = await loadForStudent(user);
  if (!data) return null;
  return toRecoveryResponse(data, run(data, record?.choices ?? []), record, { editable: true });
}

function assertValidChoices(result) {
  if (result.invalidChoices.length) {
    throw new AppError(400, `Not an available option: ${result.invalidChoices.join(', ')}. Reload the page to see the current options.`);
  }
}

// What the plan would look like with these picks (nothing is saved). A pick that one of the other
// picks made impossible (e.g. now before its prerequisite) falls back to the recommended option and
// is listed in droppedChoices, so the student can keep exploring.
export async function previewMyRecovery(user, { choices }) {
  const { data, record } = await loadForStudent(user);
  if (!data) throw new NotFoundError('You have no accepted graduation plan');
  const result = run(data, choices);
  return { ...toRecoveryResponse(data, result, record, { editable: true }), droppedChoices: result.invalidChoices };
}

// The student continues with this path: their picks are saved and their Advisor is told.
// The accepted graduation plan stays exactly as it was.
export async function saveMyRecovery(user, { choices }) {
  const { data } = await loadForStudent(user);
  if (!data) throw new NotFoundError('You have no accepted graduation plan');
  const result = run(data, choices);
  assertValidChoices(result);
  if (result.onTrack) throw new AppError(409, 'Your graduation plan is on track: there is nothing to change');

  // Store every affected course's selected term (the recommended one where nothing was picked)
  const stored = result.issues
    .filter((issue) => issue.selected)
    .map((issue) => ({ courseCode: issue.courseCode, academicYear: issue.selected.academicYear, season: issue.selected.season }));
  // The path saved before (for this plan): tells a first choice from a change, and a re-save of the
  // same picks (nothing to tell the Advisor)
  const previous = await PlanRecovery.findOne({ student: data.student._id }).lean();
  const samePlan = previous && String(previous.graduationPlan) === String(data.plan.id);
  const before = samePlan ? previous.choices : [];

  const record = await PlanRecovery.findOneAndUpdate(
    { student: data.student._id },
    {
      graduationPlan: data.plan.id,
      choices: stored,
      savedAt: new Date(),
      acknowledgedAt: null,
      acknowledgedBy: null,
      // A record left from an older accepted plan: what was reported then does not count for this one
      ...(samePlan ? {} : { notifiedIssues: [] }),
    },
    { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();

  if (data.student.advisorId && !sameKeys(before.map(choiceKey), stored.map(choiceKey))) {
    const notification = recoveryChoiceNotification(data.student, picksOf(result.issues), result.projected, before.length > 0);
    await notifyUser(data.student.advisorId, notification).catch(() => {}); // a failed notification does not undo the student's choice
  }
  return toRecoveryResponse(data, run(data, record.choices), record, { editable: true });
}

// An Advisor or Coordinator looks at a student's Living plan (read-only)
export async function getRecoveryForStudent(viewer, studentId) {
  const data = await getAcceptedPlanForRecovery(viewer, studentId);
  if (!data) throw new NotFoundError('No accepted graduation plan found for this student');
  const record = await savedRecord(data);
  const canAcknowledge = viewer.role === 'advisor' && String(data.student.advisorId) === String(viewer.id);
  return toRecoveryResponse(data, run(data, record?.choices ?? []), record, { editable: false, canAcknowledge });
}

// Undo: the student's saved path is removed, so the recommended options are shown again. Their
// Advisor is told (they were told about the path). The accepted plan is never changed.
export async function withdrawMyRecovery(user) {
  const { data, record } = await loadForStudent(user);
  if (!data) throw new NotFoundError('You have no accepted graduation plan');
  if (!record?.choices?.length) throw new ConflictError('You have no saved path to undo');
  const updated = await PlanRecovery.findOneAndUpdate(
    { student: data.student._id },
    { choices: [], savedAt: null, acknowledgedAt: null, acknowledgedBy: null },
    { returnDocument: 'after' }
  ).lean();
  if (data.student.advisorId) {
    await notifyUser(data.student.advisorId, {
      title: 'A student undid their recovery path',
      message: `${data.student.fullName} (${data.student.studentId}) undid their saved recovery path: the recommended options are shown again until they choose. Their accepted graduation plan is unchanged.`,
    }).catch(() => {});
  }
  return toRecoveryResponse(data, run(data, []), updated, { editable: true });
}

// "What if I fail this?": the student's path if these running-term courses were failed. Nothing is
// saved and nobody is told. Only courses of the running term that are not passed may be picked.
export async function whatIfMyRecovery(user, { courseCodes }) {
  const { data, record } = await loadForStudent(user);
  if (!data) throw new NotFoundError('You have no accepted graduation plan');
  const running = data.plan.terms.find((t) => termKey(t) === termKey(data.current));
  const candidates = new Set(
    (running?.courses ?? []).map((c) => c.courseCode).filter((code) => !data.passedCodes.includes(code))
  );
  const unknown = courseCodes.filter((code) => !candidates.has(code));
  if (unknown.length) {
    throw new AppError(400, `Only courses of your plan for this term can be tried: ${unknown.join(', ')}`);
  }
  const result = run(data, record?.choices ?? [], {
    assumeFailed: courseCodes,
    currentCodes: data.currentCodes.filter((code) => !courseCodes.includes(code)),
    failedAttempts: [
      ...data.failedAttempts.filter((a) => !courseCodes.includes(a.courseCode)),
      ...courseCodes.map((courseCode) => ({ courseCode, grade: 'F' })),
    ],
  });
  return { ...toRecoveryResponse(data, result, record, { editable: false }), whatIf: courseCodes };
}

// --- The Advisor's list -----------------------------------------------------------------

// One row of the list: who, what is off-plan, where graduation lands, and what the student chose
function toListRow(data, result, record) {
  const savedAt = record?.savedAt ?? (record?.choices?.length ? record.updatedAt : null);
  const acknowledgedAt = acknowledgedAtOf(record);
  return {
    graduationPlanId: data.plan.id,
    studentId: data.student.studentId,
    fullName: data.student.fullName,
    currentSemester: data.student.currentSemester,
    academicStanding: data.student.academicStanding,
    status: result.onTrack ? 'onTrack' : 'offTrack',
    issues: result.issues.map(({ courseCode, reason, grade }) => ({ courseCode, reason, grade: grade ?? null })),
    plannedLastSemester: result.original.lastSemester,
    lastSemester: result.projected.lastSemester,
    graduatesOnTime: result.projected.graduatesOnTime,
    savedAt,
    acknowledgedAt,
    // The student saved a path the Advisor has not acknowledged yet
    needsReview: Boolean(savedAt) && !acknowledgedAt && !result.onTrack,
  };
}

// Most urgent first: a path to review, then graduating later, then the rest
const urgency = (row) => (row.needsReview ? 0 : 2) + (row.graduatesOnTime ? 1 : 0);

// The students who went off their accepted plan, among those this viewer may see (an Advisor: the
// plans they may view, a Coordinator: all), each with their Living plan in one line. Students still
// on track are left out: there is nothing for the Advisor to do for them.
export async function listRecoveries(viewer) {
  const rows = [];
  for (const studentId of await listStudentsWithAcceptedPlans()) {
    const data = await getAcceptedPlanForRecovery(viewer, studentId);
    if (!data) continue;
    const record = await savedRecord(data);
    const result = run(data, record?.choices ?? []);
    if (result.onTrack) continue;
    rows.push(toListRow(data, result, record));
  }
  return rows.sort(
    (a, b) => urgency(a) - urgency(b) || (b.lastSemester ?? 0) - (a.lastSemester ?? 0) || a.studentId.localeCompare(b.studentId)
  );
}

// The assigned Advisor saw the student's saved path; the student is told. Changing the path later
// clears it.
export async function acknowledgeRecovery(viewer, studentId) {
  const data = await getAcceptedPlanForRecovery(viewer, studentId);
  if (!data || String(data.student.advisorId) !== String(viewer.id)) {
    throw new NotFoundError('No accepted graduation plan found for one of your students');
  }
  const record = await savedRecord(data);
  if (!record?.choices?.length) throw new ConflictError('The student has not chosen a recovery path yet');
  const updated = await PlanRecovery.findOneAndUpdate(
    { _id: record._id },
    { acknowledgedAt: new Date(), acknowledgedBy: viewer.id },
    { returnDocument: 'after' }
  ).lean();
  await notifyUser(data.student._id, {
    title: 'Your Advisor saw your recovery path',
    message: 'Your Advisor has seen the path you chose to get back on track. Your accepted graduation plan is unchanged.',
  }).catch(() => {});
  return toRecoveryResponse(data, run(data, updated.choices), updated, { editable: false, canAcknowledge: true });
}

// --- Drift check (scheduled job) ---------------------------------------------------------

// One student: works out what is off their accepted plan now, and tells them and their Advisor
// about anything not reported before. Only the record of what was reported is saved (before the
// notifications, so a retry never sends the same news twice); the accepted plan is never changed.
async function checkStudentDrift(studentId) {
  const data = await getAcceptedPlanForDriftCheck(studentId);
  if (!data) return { status: 'none' };

  const record = await PlanRecovery.findOne({ student: data.student._id }).lean();
  const samePlan = record && String(record.graduationPlan) === String(data.plan.id);
  const notified = samePlan ? record.notifiedIssues ?? [] : [];
  const saved = samePlan ? record.choices : [];

  const { issues } = run(data, saved);
  const fresh = unreportedIssues(issues, notified);
  const keys = issues.map(issueKey);
  // Nothing new, and nothing went away: no write, no notification
  if (!fresh.length && sameKeys(notified, keys)) return { status: 'none' };

  await PlanRecovery.updateOne(
    { student: data.student._id },
    samePlan
      ? { $set: { notifiedIssues: keys } }
      : { $set: { graduationPlan: data.plan.id, choices: [], savedAt: null, acknowledgedAt: null, acknowledgedBy: null, notifiedIssues: keys } },
    { upsert: true, runValidators: true }
  );
  if (!fresh.length) return { status: 'none' }; // an issue went away (e.g. a grade was corrected)

  const bestPath = run(data, []).projected; // every affected course on its recommended option
  const { student, advisor } = driftNotifications(data.student, fresh, bestPath, saved.length > 0);
  await notifyUser(data.student._id, student);
  if (data.student.advisorId) await notifyUser(data.student.advisorId, advisor);
  return { status: 'notified', courses: fresh.map(issueKey) };
}

// Checks every active student with an accepted graduation plan and sends the drift notifications
// that are due. Returns { checked, notified: [{ studentId, courses }], failed: [{ studentId, error }] }.
export async function runDriftCheck() {
  const studentIds = await listStudentsWithAcceptedPlans();
  const summary = { checked: studentIds.length, notified: [], failed: [] };
  for (const studentId of studentIds) {
    try {
      const result = await checkStudentDrift(studentId);
      if (result.status === 'notified') summary.notified.push({ studentId, courses: result.courses });
    } catch (err) {
      // One student's problem must not stop the others
      summary.failed.push({ studentId, error: err.message });
    }
  }
  return summary;
}

// The scheduled job: same as running it by hand, with a line in the server log
export async function driftCheckJob() {
  const { checked, notified, failed } = await runDriftCheck();
  console.log(`Plan drift check: checked ${checked} accepted plans, notified ${notified.length}, failed ${failed.length}`);
  for (const f of failed) console.error(`Plan drift check for ${f.studentId} failed: ${f.error}`);
}
