// Service: all graduation-plan work; the only file that uses the model.
// Reads other modules only through their services (and the shared allowance rule).
import GraduationPlan from './graduation_plans.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { findStudentByStudentId, findUserById } from '../users/users.service.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
import { getRemainingCourseContext } from '../academic-records/academic-records.service.js';
import { calcAllowance, canIncreaseAllowance } from '../advising/advising.rules.js';
import {
  REQUIRED_ELECTIVES,
  canViewPlan,
  checkComplete,
  checkGraduatingWithinYear,
  checkPlacements,
  electivesStillNeeded,
  exitExamCandidate,
  isDraft,
  nextPlanTerms,
  pickCurrentTerm,
  planHourTerms,
  seasonLabel,
  sumHours,
} from './graduation_plans.rules.js';

// --- Other teams' pieces that do not exist yet --------------------------------

// TEMPORARY STUB until Team 2's extra-hours module is merged: the extra credit hours approved for
// the student in a plan term (the "separately approved" limit). Until then nothing is approved.
// eslint-disable-next-line no-unused-vars
async function getApprovedExtraHours(studentObjectId, { academicYear, term }) {
  return 0;
}

// TEMPORARY STUB until Team 2's exit-exam requests (reqs 108-109) exist. Shared contract:
// hasApprovedExitExam(studentId, courseId). Until then no exit exam is approved.
// eslint-disable-next-line no-unused-vars
async function hasApprovedExitExam(studentObjectId, courseCode) {
  return false;
}

// --- Loading -----------------------------------------------------------------

// An active advising student, or 404 (the same rule as the advising list and details)
async function findAdvisingStudent(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  return student;
}

// The plan's places (next Winter, Spring and Summer after the current term)
async function findPlanPlaces() {
  const current = pickCurrentTerm(await listTerms());
  if (!current) {
    throw new AppError(409, 'No academic term has started yet, so the graduation plan terms cannot be worked out');
  }
  return nextPlanTerms(current);
}

// Everything a plan is checked against: its places, each term's credit-hour limit and the
// student's passed, current and remaining courses
async function loadPlanningContext(student, places) {
  const [courses, hourLimits] = await Promise.all([
    getRemainingCourseContext(student._id, student.major),
    Promise.all(
      planHourTerms(places, student.currentSemester).map(async (term) => {
        const standardAllowance = calcAllowance(term.semester, student.academicStanding);
        if (standardAllowance == null) {
          throw new AppError(409, `No credit-hour allowance is defined for semester ${term.semester} (${term.name})`);
        }
        // Req 59: a student on probation cannot receive more hours than the allowance
        const approvedExtraHours = canIncreaseAllowance(student.academicStanding)
          ? await getApprovedExtraHours(student._id, { academicYear: term.academicYear, term: term.name })
          : 0;
        return {
          name: term.name,
          seasons: term.seasons,
          semester: term.semester,
          standardAllowance,
          approvedExtraHours,
          maxHours: standardAllowance + approvedExtraHours,
        };
      })
    ),
  ]);
  return { places, hourLimits, ...courses };
}

// Throws 400 with every problem found, or returns the plan's terms with their courses
function buildTerms(assignments, context) {
  const errors = checkPlacements({ assignments, ...context });
  if (errors.length) throw new AppError(400, errors.join('; '));

  const remaining = new Map(context.remainingCourses.map((course) => [course.code, course]));
  return context.places.map((place) => ({
    ...place,
    courses: assignments
      .filter((a) => a.season === place.season)
      .map(({ courseCode }) => {
        const course = remaining.get(courseCode);
        return {
          courseCode: course.code,
          courseName: course.name,
          creditHours: course.creditHours,
          courseType: course.courseType,
        };
      }),
  }));
}

// --- Req 103: create ---------------------------------------------------------

// An Advisor creates a student's graduation plan as a private draft. Every placed course is
// checked now; whether every remaining course is placed is checked on submission (107).
export async function createPlan(advisor, { studentId, assignments }) {
  const student = await findAdvisingStudent(studentId);
  if (await GraduationPlan.exists({ student: student._id })) {
    throw new ConflictError(`Student ${studentId} already has a graduation plan`);
  }

  const context = await loadPlanningContext(student, await findPlanPlaces());
  const reasons = checkGraduatingWithinYear(context);
  if (reasons.length) {
    throw new ConflictError(
      `A graduation plan is only for a student who can finish in the next two semesters and Summer: ${reasons.join('; ')}`
    );
  }
  const plan = await GraduationPlan.create({
    student: student._id,
    studentId: student.studentId,
    createdBy: advisor.id,
    terms: buildTerms(assignments, context),
  });
  return toPlanResponse(plan, { student, createdBy: advisor, context });
}

// --- Req 104: update a draft -------------------------------------------------

// A plan the Advisor created, or 404 / 403
async function findOwnPlan(advisor, planId) {
  const plan = await GraduationPlan.findById(planId);
  if (!plan) throw new NotFoundError('Graduation plan not found');
  if (String(plan.createdBy) !== String(advisor.id)) {
    throw new ForbiddenError('Only the Advisor who created this graduation plan can change it');
  }
  return plan;
}

const NOT_DRAFT = 'A submitted graduation plan cannot be changed';

// The plan's saved assignments in the same shape the Advisor sends them
const assignmentsOf = (plan) =>
  plan.terms.flatMap((term) => term.courses.map((course) => ({ courseCode: course.courseCode, season: term.season })));

// The creating Advisor replaces a draft plan's course assignments. The same checks as creating
// run again, and the plan's terms move on to the next three terms if a term has started since.
export async function updatePlan(advisor, planId, { assignments }) {
  const plan = await findOwnPlan(advisor, planId);
  if (!isDraft(plan)) throw new ConflictError(NOT_DRAFT);

  const student = await findAdvisingStudent(plan.studentId);
  const context = await loadPlanningContext(student, await findPlanPlaces());
  const terms = buildTerms(assignments, context);

  // Only while still a draft: a submission between the check above and now must win
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: 'Draft' },
    { terms },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ConflictError(NOT_DRAFT);
  return toPlanResponse(updated, { student, createdBy: advisor, context });
}

// --- Req 105: delete a draft -------------------------------------------------

export async function deletePlan(advisor, planId) {
  const plan = await findOwnPlan(advisor, planId);
  if (!isDraft(plan)) throw new ConflictError('A submitted graduation plan cannot be deleted');
  // Only while still a draft, in case it was submitted in the meantime
  const { deletedCount } = await GraduationPlan.deleteOne({ _id: plan._id, status: 'Draft' });
  if (!deletedCount) throw new ConflictError('A submitted graduation plan cannot be deleted');
}

// --- Req 107: submit ---------------------------------------------------------

// The creating Advisor submits a finished draft for the Coordinator's decision. Every check runs
// again on the saved plan (the student's record or the terms may have changed since it was saved),
// then the plan must be complete. It becomes read-only while awaiting the decision (113).
export async function submitPlan(advisor, planId) {
  const plan = await findOwnPlan(advisor, planId);
  if (!isDraft(plan)) throw new ConflictError('This graduation plan has already been submitted');

  const student = await findAdvisingStudent(plan.studentId);
  const context = await loadPlanningContext(student, await findPlanPlaces());
  const assignments = assignmentsOf(plan);
  const terms = buildTerms(assignments, context); // 400 if a placement is no longer valid

  const candidate = exitExamCandidate({ assignments, ...context });
  const approvedExitExamCodes =
    candidate && (await hasApprovedExitExam(student._id, candidate)) ? [candidate] : [];
  const errors = checkComplete({ assignments, ...context, approvedExitExamCodes });
  if (errors.length) throw new AppError(400, `The plan cannot be submitted: ${errors.join('; ')}`);

  const submitted = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: 'Draft' },
    { terms, status: 'Submitted', submittedAt: new Date() },
    { new: true, runValidators: true }
  );
  if (!submitted) throw new ConflictError('This graduation plan has already been submitted');
  return toPlanResponse(submitted, { student, createdBy: advisor, context });
}

// --- Req 106: view one plan --------------------------------------------------

// A draft is visible only to its creating Advisor; anyone else gets 404, as if it did not exist
export async function getPlan(viewer, planId) {
  const plan = await GraduationPlan.findById(planId);
  if (!plan || !canViewPlan(viewer, plan)) throw new NotFoundError('Graduation plan not found');

  const [student, creator] = await Promise.all([
    findStudentByStudentId(plan.studentId),
    findUserById(plan.createdBy),
  ]);
  if (!student) throw new NotFoundError('Graduation plan not found');
  const context = await loadPlanningContext(student, await findPlanPlaces());
  const createdBy = creator
    ? { id: String(creator._id), name: creator.fullName, email: creator.gucEmail }
    : { id: String(plan.createdBy), name: null, email: null };
  return toPlanResponse(plan, { student, createdBy, context });
}

// --- For other modules -------------------------------------------------------

// Students (database ids, as strings) whose plan is waiting on the Coordinator's decision:
// the advising list's 'graduation_plan' pending-request type (reqs 50-52)
export async function findStudentsWithSubmittedPlans(studentObjectIds) {
  const plans = await GraduationPlan.find({ student: { $in: studentObjectIds }, status: 'Submitted' })
    .select('student')
    .lean();
  return new Set(plans.map((plan) => String(plan.student)));
}

// --- Req 103: what the Advisor plans with ------------------------------------

// The plan's terms, each term's credit-hour limit and the student's remaining courses, so the
// Advisor can build a plan before creating it. Also the student's existing plan, but only its
// creator sees its content: a draft is private to the Advisor who created it (106).
export async function getPlanningOptions(advisor, studentId) {
  const student = await findAdvisingStudent(studentId);
  const [context, plan] = await Promise.all([
    findPlanPlaces().then((places) => loadPlanningContext(student, places)),
    GraduationPlan.findOne({ student: student._id }),
  ]);
  const ownPlan = plan && String(plan.createdBy) === String(advisor.id);
  const reasons = checkGraduatingWithinYear(context);

  return {
    student: toStudentSummary(student),
    terms: context.places.map((place) => ({ ...place, name: seasonLabel(place) })),
    hourLimits: context.hourLimits.map(toHourLimit),
    remainingCourses: context.remainingCourses.map(
      ({ code, name, creditHours, courseType, offeringSeasons, prerequisites }) => ({
        courseCode: code,
        courseName: name,
        creditHours,
        courseType,
        offeringSeasons,
        prerequisites: prerequisites.map((p) => ({ courseCode: p.code, courseName: p.name })),
      })
    ),
    electives: { required: REQUIRED_ELECTIVES, passed: context.passedElectives },
    // Whether a plan can be created: the remaining courses must fit in the plan's terms
    graduatingWithinYear: { eligible: reasons.length === 0, reasons },
    hasPlan: Boolean(plan),
    graduationPlan: ownPlan ? toPlanResponse(plan, { student, createdBy: advisor, context }) : null,
  };
}

// --- Response ----------------------------------------------------------------

const toStudentSummary = (student) => ({
  studentId: student.studentId,
  fullName: student.fullName,
  major: student.major,
  currentSemester: student.currentSemester,
  academicStanding: student.academicStanding,
});

const toHourLimit = ({ name, seasons, semester, standardAllowance, approvedExtraHours, maxHours }) => ({
  name,
  seasons,
  semester,
  standardAllowance,
  approvedExtraHours,
  maxHours,
});

// One shape for every graduation-plan response. Totals, limits and unassigned courses are
// calculated here, never stored.
function toPlanResponse(plan, { student, createdBy, context }) {
  const placed = new Set(plan.terms.flatMap((t) => t.courses.map((c) => c.courseCode)));
  const unassigned = context.remainingCourses.filter((c) => !placed.has(c.code));
  const assignedElectives = plan.terms.flatMap((t) => t.courses).filter((c) => c.courseType === 'elective');

  return {
    id: plan._id,
    status: plan.status,
    student: { studentId: student.studentId, fullName: student.fullName, major: student.major },
    createdBy: { id: createdBy.id, fullName: createdBy.name, gucEmail: createdBy.email },
    terms: plan.terms.map((term) => ({
      academicYear: term.academicYear,
      season: term.season,
      name: seasonLabel(term),
      creditHours: sumHours(term.courses),
      courses: term.courses.map(({ courseCode, courseName, creditHours, courseType }) => ({
        courseCode,
        courseName,
        creditHours,
        courseType,
      })),
    })),
    hourLimits: context.hourLimits.map((limit) => ({
      ...toHourLimit(limit),
      assignedHours: sumHours(
        plan.terms.filter((t) => limit.seasons.includes(t.season)).flatMap((t) => t.courses)
      ),
    })),
    // Core and huma courses still to place (all of them must be placed before submission)
    unassignedCourses: unassigned
      .filter((c) => c.courseType !== 'elective')
      .map(({ code, name, creditHours, courseType, offeringSeasons }) => ({
        courseCode: code,
        courseName: name,
        creditHours,
        courseType,
        offeringSeasons,
      })),
    electives: {
      required: REQUIRED_ELECTIVES,
      passed: context.passedElectives,
      assigned: assignedElectives.length,
      stillNeeded: Math.max(electivesStillNeeded(context.passedElectives) - assignedElectives.length, 0),
    },
    submittedAt: plan.submittedAt ?? null,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}
