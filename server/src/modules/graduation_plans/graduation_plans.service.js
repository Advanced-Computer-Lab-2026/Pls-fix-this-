// Service: all graduation-plan work; the only file that uses the model.
// Reads other modules only through their services (and the shared allowance rule).
import GraduationPlan from './graduation_plans.model.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { startOfCairoDay, startOfNextCairoDay } from '../../core/utils/cairoDate.js';
import { findStudentByStudentId, findStudents, findUserById } from '../users/users.service.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
import {
  findCurriculum,
  getCourseOutcomes,
  getRemainingCourseContext,
} from '../academic-records/academic-records.service.js';
import { calcAllowance, canIncreaseAllowance, isBachelorEligible, pickBachelorTerm } from '../advising/advising.rules.js';
// Team 4's draft schedules: where the bachelor project was added from the Overview (req 60)
import { getDraft } from '../advisingSchedules/advisingSchedules.service.js';
// Team 2's exit-exam requests (reqs 108-109): a failed course with an approved exit exam may stay
// unassigned when the plan is submitted (req 107)
import { hasApprovedExitExam } from '../exit-exams/exit-exams.service.js';
// Req 120: the Coordinators hear about a submitted plan (Team 2)
import { notifyGraduationPlanSubmitted } from '../staff-notifications/staff-notifications.service.js';
import { notifyStudent } from '../notifications/notifications.service.js';
import {
  GRADUATION_SEMESTER,
  REQUIRED_ELECTIVES,
  canViewPlan,
  checkComplete,
  BACHELOR_PROJECT_CODE,
  BACHELOR_SEASONS,
  bachelorTermOf,
  scheduledBachelorProblems,
  doneBeforeBachelor,
  isBachelorHuma,
  isBachelorPlace,
  isBachelorProject,
  suggestBachelorTerm,
  checkPlacements,
  electivesStillNeeded,
  exitExamCandidate,
  graduatesOnTime,
  isAssignedAdvisor,
  EDITABLE_STATUSES,
  isEditable,
  lastPlannedSemester,
  pickCurrentTerm,
  planHourTerms,
  planPlaces,
  planDecisionNotification,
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


// --- Loading -----------------------------------------------------------------

// An active advising student, or 404 (the same rule as the advising list and details)
async function findAdvisingStudent(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student || student.studentType !== 'advising' || !student.isActive) {
    throw new NotFoundError('Advising student not found');
  }
  return student;
}

// The student's Advisor now (users.service populates advisorId with the Advisor's name and email)
const assignedAdvisorOf = (student) => student.advisorId ?? null;
const assignedAdvisorIdOf = (student) => assignedAdvisorOf(student)?._id ?? null;

function assertAssignedAdvisor(advisor, student) {
  if (!isAssignedAdvisor(advisor, assignedAdvisorIdOf(student))) {
    throw new ForbiddenError("Only the student's assigned Advisor can work on their graduation plan");
  }
}

// The plan's places: from the next term until semester 10, plus the semesters the Advisor added
async function findPlanPlaces(student, extraSemesters) {
  const current = pickCurrentTerm(await listTerms());
  if (!current) {
    throw new AppError(409, 'No academic term has started yet, so the graduation plan terms cannot be worked out');
  }
  return planPlaces({ current, currentSemester: student.currentSemester, extraSemesters });
}

// Everything a plan is checked against: its places, each term's credit-hour limit and the
// student's passed, current and remaining courses
async function loadPlanningContext(student, extraSemesters) {
  const places = await findPlanPlaces(student, extraSemesters);
  const [courses, outcomes, curriculum, hourLimits] = await Promise.all([
    getRemainingCourseContext(student._id, student.major),
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
    Promise.all(
      planHourTerms(places).map(async (term) => {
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
          places: term.places,
          semester: term.semester,
          standardAllowance,
          approvedExtraHours,
          maxHours: standardAllowance + approvedExtraHours,
        };
      })
    ),
  ]);
  // failedAttempts: the latest failing attempts with their grades (req 59 tells F / FF from FA)
  return { places, hourLimits, extraSemesters, ...courses, curriculum, failedAttempts: outcomes.failed };
}

// Req 59's bachelor eligibility by the plan's bachelor semester: what is passed, taken now or
// placed before it counts as done. null when no bachelor semester is chosen.
function bachelorEligibilityOf(context, assignments, bachelorTerm) {
  if (!bachelorTerm) return null;
  const done = doneBeforeBachelor({ bachelorTerm, assignments, ...context });
  const doneSet = new Set(done);
  return isBachelorEligible({
    curriculum: context.curriculum,
    passedCodes: done,
    failed: context.failedAttempts.filter((attempt) => !doneSet.has(attempt.courseCode)),
  });
}



// Req 60: the Winter / Spring term whose draft schedule holds BACH 800 (added from the Overview),
// as { academicYear, season }, or null. A draft the viewer cannot open counts as none.
async function findScheduledBachelorTerm(student, user) {
  const terms = await listTerms();
  for (const season of BACHELOR_SEASONS) {
    const term = pickBachelorTerm(terms, season);
    if (!term) continue;
    const draft = await getDraft(student._id, term._id, user).catch((error) => {
      if (error instanceof AppError && error.status < 500) return null;
      throw error;
    });
    if (draft?.schedule.courses.some((course) => isBachelorProject(course.courseCode))) {
      return { academicYear: term.academicYear, season: term.season };
    }
  }
  return null;
}

// Everything that stops a plan from being submitted or accepted: completeness (107) and the
// bachelor project matching the student's draft schedule (60)
async function submissionProblems(plan, student, context, user) {
  const assignments = assignmentsOf(plan);
  const bachelorTerm = bachelorTermOf(assignments);
  const candidate = exitExamCandidate({ assignments, ...context });
  const [approved, scheduledTerm] = await Promise.all([
    candidate ? hasApprovedExitExam(student._id, candidate) : false,
    findScheduledBachelorTerm(student, user),
  ]);
  return [
    ...checkComplete({
      assignments,
      ...context,
      approvedExitExamCodes: approved ? [candidate] : [],
      bachelorTerm,
      bachelorEligibility: bachelorEligibilityOf(context, assignments, bachelorTerm),
    }),
    ...scheduledBachelorProblems({ scheduledTerm, bachelorTerm, places: context.places }),
  ];
}

// Throws 400 with every problem found, or returns the plan's terms with their courses
function buildTerms(assignments, context) {
  const errors = checkPlacements({ assignments, ...context, bachelorTerm: bachelorTermOf(assignments) });
  if (errors.length) throw new AppError(400, errors.join('; '));

  const remaining = new Map(context.remainingCourses.map((course) => [course.code, course]));
  return context.places.map(({ academicYear, season }) => ({
    academicYear,
    season,
    courses: assignments
      .filter((a) => a.academicYear === academicYear && a.season === season)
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

// The plan's saved assignments in the same shape the Advisor sends them
const assignmentsOf = (plan) =>
  plan.terms.flatMap((term) =>
    term.courses.map((course) => ({
      courseCode: course.courseCode,
      academicYear: term.academicYear,
      season: term.season,
    }))
  );

// The plan with its student, for the student's assigned Advisor only (404 / 403 otherwise)
async function findPlanForAdvisor(advisor, planId) {
  const plan = await GraduationPlan.findById(planId);
  if (!plan) throw new NotFoundError('Graduation plan not found');
  const student = await findAdvisingStudent(plan.studentId);
  assertAssignedAdvisor(advisor, student);
  return { plan, student };
}

const NOT_DRAFT = 'A submitted graduation plan cannot be changed';

// --- Req 103: create ---------------------------------------------------------

// The student's assigned Advisor creates their graduation plan as a private draft: every term from
// the next one until semester 10, plus any semesters added because the courses do not fit by then.
// Every placed course is checked now; completeness is checked on submission (107).
export async function createPlan(advisor, { studentId, assignments, extraSemesters }) {
  const student = await findAdvisingStudent(studentId);
  assertAssignedAdvisor(advisor, student);
  if (await GraduationPlan.exists({ student: student._id })) {
    throw new ConflictError(`Student ${studentId} already has a graduation plan`);
  }

  const context = await loadPlanningContext(student, extraSemesters);
  const plan = await GraduationPlan.create({
    student: student._id,
    studentId: student.studentId,
    createdBy: advisor.id,
    extraSemesters,
    terms: buildTerms(assignments, context),
  });
  return toPlanResponse(plan, { student, createdBy: advisor, context });
}

// --- Req 104: update a draft -------------------------------------------------

// The assigned Advisor replaces a draft's course assignments and, optionally, its number of added
// semesters (removing a semester that still has courses fails: they are not in the plan's terms).
// The same checks as creating run again, and the terms move on if a term has started since.
export async function updatePlan(advisor, planId, { assignments, extraSemesters }) {
  const { plan, student } = await findPlanForAdvisor(advisor, planId);
  if (!isEditable(plan)) throw new ConflictError(NOT_DRAFT);

  const extra = extraSemesters ?? plan.extraSemesters ?? 0;
  const context = await loadPlanningContext(student, extra);
  const terms = buildTerms(assignments, context);

  // Only while still a draft: a submission between the check above and now must win
  const updated = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: { $in: EDITABLE_STATUSES } },
    { terms, extraSemesters: extra },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ConflictError(NOT_DRAFT);
  return toPlanResponse(updated, { student, createdBy: await creatorOf(updated), context });
}

// --- Req 105: delete a draft -------------------------------------------------

export async function deletePlan(advisor, planId) {
  const { plan } = await findPlanForAdvisor(advisor, planId);
  if (!isEditable(plan)) throw new ConflictError('A submitted graduation plan cannot be deleted');
  // Only while still a draft, in case it was submitted in the meantime
  const { deletedCount } = await GraduationPlan.deleteOne({ _id: plan._id, status: { $in: EDITABLE_STATUSES } });
  if (!deletedCount) throw new ConflictError('A submitted graduation plan cannot be deleted');
}

// --- Req 107: submit ---------------------------------------------------------

// The assigned Advisor submits a finished draft for the Coordinator's decision. Every check runs
// again on the saved plan (the student's record or the terms may have changed since it was saved),
// then the plan must be complete. It becomes read-only while awaiting the decision (113).
export async function submitPlan(advisor, planId) {
  const { plan, student } = await findPlanForAdvisor(advisor, planId);
  if (!isEditable(plan)) throw new ConflictError('This graduation plan has already been submitted');

  const context = await loadPlanningContext(student, plan.extraSemesters ?? 0);
  const terms = buildTerms(assignmentsOf(plan), context); // 400 if a placement is no longer valid

  const errors = await submissionProblems(plan, student, context, advisor);
  if (errors.length) throw new AppError(400, `The plan cannot be submitted: ${errors.join('; ')}`);

  const submitted = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: { $in: EDITABLE_STATUSES } },
    { terms, status: 'Submitted', submittedAt: new Date(), submittedBy: advisor.id, decision: null },
    { new: true, runValidators: true }
  );
  if (!submitted) throw new ConflictError('This graduation plan has already been submitted');
  // Req 120: the Coordinators are told the plan waits for their decision (a failure is only logged)
  await notifyGraduationPlanSubmitted({ studentId: student._id, advisorName: advisor.name });
  return toPlanResponse(submitted, { student, createdBy: await creatorOf(submitted), context });
}

// --- Req 106: view one plan --------------------------------------------------

// A draft is visible only to the student's assigned Advisor; anyone else gets 404, as if it did
// not exist. Submitted: also Coordinators. Accepted: also the student (114).
export async function getPlan(viewer, planId) {
  const plan = await GraduationPlan.findById(planId);
  if (!plan) throw new NotFoundError('Graduation plan not found');
  const student = await findStudentByStudentId(plan.studentId);
  if (!student || !canViewPlan(viewer, plan, assignedAdvisorIdOf(student))) {
    throw new NotFoundError('Graduation plan not found');
  }
  const context = await loadPlanningContext(student, plan.extraSemesters ?? 0);
  return toPlanResponse(plan, { student, createdBy: await creatorOf(plan), context });
}

// --- Req 114: the student's own accepted plan -------------------------------

// The student's graduation plan once the Coordinator accepted it, or null. Before acceptance
// nothing is shown, not even whether a plan exists.
export async function getMyAcceptedPlan(student) {
  const plan = await GraduationPlan.findOne({ student: student.id, status: 'Accepted' }).select('_id').lean();
  return plan ? getPlan(student, plan._id) : null;
}

// --- Req 103: what the Advisor plans with ------------------------------------

// The plan's terms (from the next one until semester 10, plus extraSemesters added ones), each
// term's credit-hour limit and the student's remaining courses, so the Advisor can build a plan.
// extraSemesters defaults to the saved plan's. The plan itself follows canViewPlan: a draft only
// for the Advisor who created it; a submitted one for the Advisor who submitted it (and the
// student's current Advisor). Anyone else only learns that a plan exists.
export async function getPlanningOptions(advisor, studentId, { extraSemesters } = {}) {
  const student = await findAdvisingStudent(studentId);
  const plan = await GraduationPlan.findOne({ student: student._id });
  // From the query string: validated as a whole number, but Express 5 hands the query over as text
  const extra = extraSemesters != null ? Number(extraSemesters) : (plan?.extraSemesters ?? 0);
  const [context, scheduledTerm] = await Promise.all([
    loadPlanningContext(student, extra),
    findScheduledBachelorTerm(student, advisor),
  ]);
  const assignedToYou = isAssignedAdvisor(advisor, assignedAdvisorIdOf(student));
  const assigned = assignedAdvisorOf(student);

  return {
    student: toStudentSummary(student),
    assignedAdvisor: assigned ? { fullName: assigned.fullName, gucEmail: assigned.gucEmail } : null,
    assignedToYou,
    graduationSemester: GRADUATION_SEMESTER,
    extraSemesters: extra,
    terms: context.places.map(toPlace),
    hourLimits: context.hourLimits.map(toHourLimit),
    // The bachelor project: done already, or where it would usually go (the semester-8 term)
    bachelorProject: {
      courseCode: BACHELOR_PROJECT_CODE,
      done: context.passedCodes.includes(BACHELOR_PROJECT_CODE) || context.currentCodes.includes(BACHELOR_PROJECT_CODE),
      suggestedTerm: suggestBachelorTerm(context.places),
      // The term whose draft schedule already holds it (req 60); the plan must use that term
      scheduledTerm,
    },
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
    hasPlan: Boolean(plan),
    graduationPlan:
      plan && canViewPlan(advisor, plan, assignedAdvisorIdOf(student))
        ? toPlanResponse(plan, { student, createdBy: await creatorOf(plan), context })
        : null,
  };
}

// --- Req 110: the list of submitted plans ------------------------------------

// Every plan that is not a private draft (Submitted, Accepted or Rejected), newest submission first.
// A Coordinator sees all of them; an Advisor only the ones they submitted. Private drafts never
// appear (they stay with the Advisor who created them). Each row says whether the student
// graduates on time and in which semester.
// Reqs 111-112: optionally filtered by status, submitting Advisor and submission date (a Cairo
// calendar day), and searched by student ID or the submitting Advisor's name or GUC email.
export async function listPlans(viewer, { search, status, advisor, submittedOn } = {}) {
  const filter = { status: status ?? { $ne: 'Draft' } };
  if (advisor) filter.submittedBy = advisor;
  // An Advisor: only their own submissions (an "Advisor" filter naming someone else finds nothing)
  if (viewer.role === 'advisor') {
    filter.submittedBy = advisor && String(advisor) !== String(viewer.id) ? null : viewer.id;
  }
  if (submittedOn) {
    filter.submittedAt = { $gte: startOfCairoDay(submittedOn), $lt: startOfNextCairoDay(submittedOn) };
  }
  const plans = await GraduationPlan.find(filter).sort({ submittedAt: -1, _id: -1 }).lean();
  if (!plans.length) return [];

  const submitterIds = [...new Set(plans.map((p) => p.submittedBy).filter(Boolean).map(String))];
  const [students, submitters, terms] = await Promise.all([
    findStudents({ _id: { $in: plans.map((p) => p.student) } }),
    Promise.all(submitterIds.map((id) => findUserById(id))),
    listTerms(),
  ]);
  const studentById = new Map(students.map((s) => [String(s._id), s]));
  const submitterById = new Map(submitters.filter(Boolean).map((u) => [String(u._id), u]));
  const current = pickCurrentTerm(terms);

  const pattern = search?.trim() ? new RegExp(escapeRegex(search.trim()), 'i') : null;
  const matches = (row) =>
    !pattern ||
    [row.student.studentId, row.submittedBy?.fullName, row.submittedBy?.gucEmail].some(
      (text) => text && pattern.test(text)
    );

  const rows = plans.map((plan) => {
    const student = studentById.get(String(plan.student));
    const submitter = plan.submittedBy ? submitterById.get(String(plan.submittedBy)) : null;
    const places =
      current && Number.isInteger(student?.currentSemester)
        ? planPlaces({ current, currentSemester: student.currentSemester, extraSemesters: plan.extraSemesters ?? 0 })
        : [];
    const assignments = assignmentsOf(plan);
    return {
      id: plan._id,
      student: { studentId: plan.studentId, fullName: student?.fullName ?? null },
      submittedBy: submitter ? { fullName: submitter.fullName, gucEmail: submitter.gucEmail } : null,
      status: plan.status,
      submittedAt: plan.submittedAt,
      graduatesOnTime: graduatesOnTime({ assignments, places }),
      lastSemester: lastPlannedSemester({ assignments, places }),
      // The viewer opens it in the plan builder to correct it: it was rejected and they are the
      // student's Advisor. Submitted and accepted plans open read-only.
      canEdit: Boolean(student) && plan.status === 'Rejected' && isAssignedAdvisor(viewer, assignedAdvisorIdOf(student)),
    };
  });
  return rows.filter(matches);
}

// --- Req 113: the Coordinator accepts or rejects a submitted plan ------------

// Accepting confirms the student can complete the remaining requirements as planned; the plan
// then becomes visible to the student (114). Rejecting returns it to the student's assigned
// Advisor to correct and resubmit (it stays in the lists as Rejected). Both need a response note.
export async function decidePlan(coordinator, planId, { decision, responseNote }) {
  const plan = await GraduationPlan.findById(planId);
  if (!plan) throw new NotFoundError('Graduation plan not found');
  if (plan.status !== 'Submitted') {
    throw new ConflictError('Only a submitted graduation plan can be accepted or rejected');
  }
  // Accepting checks the plan again: the student's record or schedule may have changed since it
  // was submitted (e.g. BACH 800 added to a draft in another term); the Coordinator rejects it instead
  if (decision === 'Accepted') {
    const student = await findAdvisingStudent(plan.studentId);
    const context = await loadPlanningContext(student, plan.extraSemesters ?? 0);
    const errors = await submissionProblems(plan, student, context, coordinator);
    if (errors.length) throw new AppError(400, `The plan cannot be accepted: ${errors.join('; ')}`);
  }
  // Only while still submitted: two Coordinators deciding at once cannot both win
  const decided = await GraduationPlan.findOneAndUpdate(
    { _id: plan._id, status: 'Submitted' },
    { status: decision, decision: { decidedBy: coordinator.id, decidedAt: new Date(), responseNote } },
    { new: true, runValidators: true }
  );
  if (!decided) throw new ConflictError('Only a submitted graduation plan can be accepted or rejected');
  // Tell the student (req 117); a failed notification is only logged
  await notifyStudent(decided.student, 'graduation_plan_decision', planDecisionNotification(decision, responseNote));
  return getPlan(coordinator, planId);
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

// The Living plan (plan_recovery module): a student's ACCEPTED plan, read-only, with everything
// needed to compare it with what really happened. null when the student has no accepted plan or
// the viewer may not see it (the same rule as viewing the plan, canViewPlan). Never changes the plan.
export async function getAcceptedPlanForRecovery(viewer, studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student) return null;
  const plan = await GraduationPlan.findOne({ student: student._id, status: 'Accepted' }).lean();
  if (!plan || !canViewPlan(viewer, plan, assignedAdvisorIdOf(student))) return null;
  return recoveryDataOf(student, plan);
}

// The Living plan's drift check (a scheduled job, no logged-in viewer): the university IDs of the
// active students who have an accepted plan. Read-only.
export async function listStudentsWithAcceptedPlans() {
  const plans = await GraduationPlan.find({ status: 'Accepted' }).select('student').lean();
  const students = await findStudents({ _id: { $in: plans.map((plan) => plan.student) }, isActive: true });
  return students.map((student) => student.studentId);
}

// The same data as getAcceptedPlanForRecovery, for the drift check job (system, not a user).
// null when the student has no accepted plan. Never changes the plan.
export async function getAcceptedPlanForDriftCheck(studentId) {
  const student = await findStudentByStudentId(studentId);
  if (!student) return null;
  const plan = await GraduationPlan.findOne({ student: student._id, status: 'Accepted' }).lean();
  return plan ? recoveryDataOf(student, plan) : null;
}

async function recoveryDataOf(student, plan) {
  const current = pickCurrentTerm(await listTerms());
  const context = await loadPlanningContext(student, plan.extraSemesters ?? 0);
  return {
    plan: { id: plan._id, terms: plan.terms, acceptedAt: plan.decision?.decidedAt ?? null },
    student: {
      _id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
      academicStanding: student.academicStanding,
      advisorId: assignedAdvisorIdOf(student),
    },
    current: { academicYear: current.academicYear, season: current.season },
    places: context.places,
    hourLimits: context.hourLimits,
    curriculum: context.curriculum,
    passedCodes: context.passedCodes,
    currentCodes: context.currentCodes,
    failedAttempts: context.failedAttempts.map(({ courseCode, grade }) => ({ courseCode, grade })),
  };
}

// --- Response ----------------------------------------------------------------

// The Advisor who created the plan, as { id, name, email } (the shape of req.user), plus the one
// who last submitted it (submitter, or null while it was never submitted)
async function creatorOf(plan) {
  const [creator, submitter, decider] = await Promise.all([
    findUserById(plan.createdBy),
    plan.submittedBy ? findUserById(plan.submittedBy) : null,
    plan.decision?.decidedBy ? findUserById(plan.decision.decidedBy) : null,
  ]);
  return {
    decider: decider ? { fullName: decider.fullName, gucEmail: decider.gucEmail } : null,
    ...(creator
      ? { id: String(creator._id), name: creator.fullName, email: creator.gucEmail }
      : { id: String(plan.createdBy), name: null, email: null }),
    submitter: submitter ? { fullName: submitter.fullName, gucEmail: submitter.gucEmail } : null,
  };
}

const toStudentSummary = (student) => ({
  studentId: student.studentId,
  fullName: student.fullName,
  major: student.major,
  currentSemester: student.currentSemester,
  academicStanding: student.academicStanding,
});

const toPlace = ({ academicYear, season, semester }) => ({
  academicYear,
  season,
  name: seasonLabel({ academicYear, season }),
  semester,
  afterGraduation: semester > GRADUATION_SEMESTER,
});

const toHourLimit = ({ name, places, semester, standardAllowance, approvedExtraHours, maxHours }) => ({
  name,
  places,
  semester,
  standardAllowance,
  approvedExtraHours,
  maxHours,
});

// One shape for every graduation-plan response. Semesters, limits, unassigned courses and whether
// the student graduates on time are calculated here, never stored.
function toPlanResponse(plan, { student, createdBy, context }) {
  const assignments = assignmentsOf(plan);
  const placed = new Set(assignments.map((a) => a.courseCode));
  const unassigned = context.remainingCourses.filter((c) => !placed.has(c.code));
  const assignedElectives = plan.terms.flatMap((t) => t.courses).filter((c) => c.courseType === 'elective');
  const semesterOf = new Map(context.places.map((place) => [seasonLabel(place), place.semester]));
  const bachelorTerm = bachelorTermOf(assignments);
  const bachelorCourses = plan.terms
    .filter((t) => isBachelorPlace(t, bachelorTerm))
    .flatMap((t) => t.courses)
    .filter((c) => !isBachelorProject(c.courseCode));
  const eligibility = bachelorEligibilityOf(context, assignments, bachelorTerm);

  return {
    id: plan._id,
    status: plan.status,
    student: { studentId: student.studentId, fullName: student.fullName, major: student.major },
    createdBy: { id: createdBy.id, fullName: createdBy.name, gucEmail: createdBy.email },
    extraSemesters: plan.extraSemesters ?? 0,
    graduatesOnTime: graduatesOnTime({ assignments, places: context.places }),
    // The bachelor-project semester: its courses (at most 2 core and 2 humanities, taken as extra
    // hours) and whether the student is bachelor-eligible by then (req 59)
    // Whether the student has already passed (or is taking) the bachelor project
    bachelorDone: context.passedCodes.includes(BACHELOR_PROJECT_CODE) || context.currentCodes.includes(BACHELOR_PROJECT_CODE),
    bachelorTerm: bachelorTerm && {
      ...bachelorTerm,
      name: seasonLabel(bachelorTerm),
      semester: semesterOf.get(seasonLabel(bachelorTerm)) ?? null,
      humaCourses: bachelorCourses.filter((c) => isBachelorHuma(c.courseCode)).length,
      coreCourses: bachelorCourses.filter((c) => !isBachelorHuma(c.courseCode) && c.courseType === 'core').length,
    },
    bachelorEligibility: eligibility && {
      eligible: eligibility.eligible,
      missingEnglish: eligibility.missingEnglish.map((c) => c.courseCode),
      incompleteCourses: eligibility.incompleteCourses.map((c) => c.courseCode),
      failedCourses: eligibility.failedCourses.map((c) => c.courseCode),
    },
    terms: plan.terms.map((term) => {
      const semester = semesterOf.get(seasonLabel(term)) ?? null;
      return {
        academicYear: term.academicYear,
        season: term.season,
        name: seasonLabel(term),
        semester,
        afterGraduation: semester != null && semester > GRADUATION_SEMESTER,
        isBachelor: isBachelorPlace(term, bachelorTerm),
        creditHours: sumHours(term.courses),
        courses: term.courses.map(({ courseCode, courseName, creditHours, courseType }) => ({
          courseCode,
          courseName,
          creditHours,
          courseType,
        })),
      };
    }),
    hourLimits: context.hourLimits.map((limit) => ({
      ...toHourLimit(limit),
      // The bachelor semester has no hour limit, only its course counts
      bachelor: Boolean(bachelorTerm) && limit.places.includes(seasonLabel(bachelorTerm)),
      assignedHours: sumHours(
        plan.terms.filter((t) => limit.places.includes(seasonLabel(t))).flatMap((t) => t.courses)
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
    submittedBy: createdBy.submitter ?? null,
    // The Coordinator's last decision (113); null when none was made since the last submission
    decision: plan.decision
      ? {
          decidedBy: createdBy.decider ?? null,
          decidedAt: plan.decision.decidedAt,
          responseNote: plan.decision.responseNote,
        }
      : null,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
  };
}
