// Service: the Living plan. Reads the accepted graduation plan through graduation_plans.service
// (never its model, and never changes it), works out the recovery paths with the rules, and keeps
// the student's chosen path in its own model.
import PlanRecovery from './plan_recovery.model.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById } from '../users/users.service.js';
import { getAcceptedPlanForRecovery } from '../graduation_plans/graduation_plans.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { calcAllowance } from '../advising/advising.rules.js';
import { planRecovery } from './plan_recovery.rules.js';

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
function toRecoveryResponse(data, result, record, { editable }) {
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
    // When the student last saved a path for this plan (null: nothing chosen yet, recommended shown)
    savedAt: record?.updatedAt ?? null,
    canChoose: editable && !result.onTrack,
  };
}

async function loadForStudent(user) {
  const data = await getAcceptedPlanForRecovery(user, await studentIdOf(user));
  if (!data) return { data: null, record: null };
  return { data, record: await savedRecord(data) };
}

const run = (data, choices) => planRecovery({ ...data, planTerms: data.plan.terms, currentSemester: data.student.currentSemester, allowanceBySemester: allowanceTable(data.student) }, choices);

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
  const record = await PlanRecovery.findOneAndUpdate(
    { student: data.student._id },
    { graduationPlan: data.plan.id, choices: stored },
    { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();

  if (data.student.advisorId) {
    const moves = stored.map((c) => `${c.courseCode} → ${c.season} ${c.academicYear}`).join(', ');
    const graduation = result.projected.graduatesOnTime
      ? 'still graduating on time'
      : `now graduating in semester ${result.projected.lastSemester}`;
    await notifyUser(data.student.advisorId, {
      title: 'A student chose a recovery path',
      message: `${data.student.fullName} (${data.student.studentId}) chose how to get back on track: ${moves} (${graduation}). Their accepted graduation plan is unchanged.`,
    }).catch(() => {}); // a failed notification does not undo the student's choice
  }
  return toRecoveryResponse(data, run(data, record.choices), record, { editable: true });
}

// An Advisor or Coordinator looks at a student's Living plan (read-only)
export async function getRecoveryForStudent(viewer, studentId) {
  const data = await getAcceptedPlanForRecovery(viewer, studentId);
  if (!data) throw new NotFoundError('No accepted graduation plan found for this student');
  const record = await savedRecord(data);
  return toRecoveryResponse(data, run(data, record?.choices ?? []), record, { editable: false });
}
