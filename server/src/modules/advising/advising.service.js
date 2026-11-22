// Service: all business logic; reads other modules only through their services
import { NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId, findAdvisingAdvisors } from '../users/users.service.js';
import {
  findCurriculum,
  getCourseOutcomes,
  getCumulativeGpa,
} from '../academic-records/academic-records.service.js';
import { findStudentsWithSubmittedPlans } from '../graduation_plans/graduation_plans.service.js';
import { loadWorkflowContext } from '../student_list/services/workflowContext.service.js';
import {
  calculateWorkflowStatus,
  calculateLastUpdate,
} from '../student_list/services/workflowStatus.service.js';
import {
  listMandatoryCandidates,
  getMandatoryCourses,
  calcStandardAllowance,
  calcAllowance,
  canIncreaseAllowance,
  isBachelorEligible,
} from './advising.rules.js';
import {
  findStudentsWithPendingRemoval,
  getApprovedRemovalCodes,
} from '../mandatory-removals/mandatory-removals.service.js';

// Reqs 50-52: active advising students, optionally searched and filtered, sorted by student ID.
// Deactivated accounts are left out.
export async function listAdvisingStudents({ search, advisor, major, reason, status, pendingType } = {}) {
  const filter = { studentType: 'advising', isActive: true };
  if (search?.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ studentId: pattern }, { fullName: pattern }, { gucEmail: pattern }];
  }
  if (advisor) filter.advisorId = advisor;
  // Exact major, any case, the same as Team 2's student list
  if (major) filter.major = new RegExp(`^${escapeRegex(major)}$`, 'i');
  if (reason) filter.advisingReasons = reason;

  const students = await findStudents(filter);
  const ids = students.map((student) => student._id);
  const [contextByStudent, submittedPlans] = await Promise.all([
    loadContext(ids),
    findStudentsWithSubmittedPlans(ids),
  ]);
  return students
    .map((student) =>
      toListItem(student, contextByStudent.get(String(student._id)), submittedPlans.has(String(student._id)))
    )
    .filter(
      (student) =>
        (!status || student.workflowStatus === status) &&
        (!pendingType || student.pendingRequestTypes.includes(pendingType))
    );
}

// Req 52: the advisors the Advisor filter can choose from (an Advisor may pick themselves or others)
export async function listAdvisors() {
  const advisors = await findAdvisingAdvisors();
  return advisors.map((advisor) => ({ id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail }));
}

// Req 53: one advising student's advising details
export async function getAdvisingStudent(studentId) {
  const student = await findAdvisingStudent(studentId);
  const [contextByStudent, gpa, submittedPlans] = await Promise.all([
    loadContext([student._id]),
    getCumulativeGpa(student._id),
    findStudentsWithSubmittedPlans([student._id]),
  ]);
  return {
    ...toListItem(student, contextByStudent.get(String(student._id)), submittedPlans.has(String(student._id))),
    faculty: student.faculty,
    gpa,
  };
}

// Req 61: failed and unattended courses the student must take again, without the ones the
// Coordinator approved for removal (req 69)
export async function getMandatoryCandidates(studentId) {
  const student = await findAdvisingStudent(studentId);
  const [outcomes, curriculum, approvedRemovalCodes] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
    getApprovedRemovalCodes(student._id),
  ]);
  const candidates = listMandatoryCandidates({ ...outcomes, curriculum, currentSemester: student.currentSemester });
  return getMandatoryCourses({ candidates, approvedRemovalCodes });
}

// Req 59: advising reasons, credit-hour allowance, schedule status and bachelor-project eligibility.
// Reasons and standing are the stored fields every other page shows; the rest is calculated.
export async function getAdvisingSummary(studentId) {
  const student = await findAdvisingStudent(studentId);
  const [contextByStudent, outcomes, curriculum] = await Promise.all([
    loadWorkflowContext([student._id]),
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
  ]);
  const { status, blockingStep } = calculateWorkflowStatus(student, contextByStudent.get(String(student._id)));
  const { currentSemester, academicStanding } = student;

  return {
    studentId: student.studentId,
    fullName: student.fullName,
    advisingReasons: student.advisingReasons ?? [],
    allowance: {
      currentSemester,
      academicStanding,
      standardHours: calcStandardAllowance(currentSemester),
      allowedHours: calcAllowance(currentSemester, academicStanding),
      canIncrease: canIncreaseAllowance(academicStanding),
    },
    workflowStatus: status,
    blockingStep,
    bachelorEligibility: isBachelorEligible({
      curriculum,
      passedCodes: outcomes.passedCodes,
      failed: outcomes.failed,
    }),
  };
}

// An active advising student, or 404: a deactivated student cannot be opened from the list either
async function findAdvisingStudent(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  return student;
}

// The workflow-status data of each student (Team 2), plus whether they have a pending
// mandatory-removal request (req 64)
async function loadContext(studentIds) {
  const [contextByStudent, pendingRemoval] = await Promise.all([
    loadWorkflowContext(studentIds),
    findStudentsWithPendingRemoval(studentIds),
  ]);
  for (const [id, context] of contextByStudent) context.pendingRemoval = pendingRemoval.has(id);
  return contextByStudent;
}

// Requests waiting on a decision, from the data the workflow status is calculated from.
// A submitted graduation plan waits on the Coordinator's decision (reqs 107, 113).
// Exit-exam requests join when their Sprint 2 module exists.
function getPendingRequestTypes(context = {}, hasSubmittedPlan = false) {
  const types = [];
  if (context.pendingSlotChange) types.push('slot_change');
  if (context.pendingRemoval) types.push('mandatory_removal');
  if (context.extraHours?.decision === 'Pending') types.push('extra_hours');
  if (hasSubmittedPlan) types.push('graduation_plan');
  return types;
}

// Same keys as Team 2's student list, so one student reads the same everywhere
function toListItem(student, context, hasSubmittedPlan = false) {
  const { status, blockingStep } = calculateWorkflowStatus(student, context);
  const advisor = student.advisorId;
  return {
    // The database id, for routes that take it (e.g. Team 4's GET /students/:studentId/schedule)
    id: student._id,
    studentId: student.studentId,
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    advisingReasons: student.advisingReasons ?? [],
    assignedAdvisor: advisor ? { fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
    workflowStatus: status,
    blockingStep,
    lastUpdate: calculateLastUpdate(student, context),
    pendingRequestTypes: getPendingRequestTypes(context, hasSubmittedPlan),
  };
}
