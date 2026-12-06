// Service: all business logic; reads other modules only through their services
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentByStudentId, findAdvisingAdvisors, findUserById } from '../users/users.service.js';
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
  buildMandatorySelection,
  checkMandatorySelection,
  calcStandardAllowance,
  calcAllowance,
  canIncreaseAllowance,
  isBachelorEligible,
  BACHELOR_PROJECT_CODE,
  BACHELOR_SEASONS,
  BACHELOR_MAX_CORE,
  BACHELOR_MAX_HUMA,
  isBachelorProject,
  splitBachelorCourses,
  bachelorCourseProblems,
  pickBachelorTerm,
  addBachelorProjectBlocker,
} from './advising.rules.js';
import { listTerms, assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import {
  findStudentsWithPendingRemoval,
  getApprovedRemovalCodes,
} from '../mandatory-removals/mandatory-removals.service.js';
// Req 63: the draft belongs to Team 4 and the offerings to Team 3; both are used through their services
import { getDraft, addMandatoryCourses, addCourse, openDraftSchedule } from '../advisingSchedules/advisingSchedules.service.js';
import { EDITABLE_STATUSES } from '../advisingSchedules/advisingSchedules.rules.js';
import { findOfferings } from '../courseOfferings/courseOfferings.service.js';

// Reqs 50-52: active advising students, optionally searched and filtered, sorted by student ID.
// Deactivated accounts are left out.
export async function listAdvisingStudents({ search, advisor, major, reason, status, pendingType } = {}) {
  const filter = { studentType: 'advising', isActive: true };
  if (search?.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ studentId: pattern }, { fullName: pattern }, { gucEmail: pattern }];
  }
  // The advisor's students: assigned to them, or (Sprint 3) covered for them while they are on leave
  if (advisor) {
    filter.$and = [{ $or: [{ advisorId: advisor }, { advisorHistory: { $elemMatch: { to: null, temporary: true, coverFor: advisor } } }] }];
  }
  // Exact major, any case, the same as Team 2's student list
  if (major) filter.major = new RegExp(`^${escapeRegex(major)}$`, 'i');
  if (reason) filter.advisingReasons = reason;

  const students = await findStudents(filter);
  const ids = students.map((student) => student._id);
  const covers = await coversOf(students);
  const [contextByStudent, submittedPlans] = await Promise.all([
    loadContext(ids),
    findStudentsWithSubmittedPlans(ids),
  ]);
  return students
    .map((student) =>
      toListItem(student, contextByStudent.get(String(student._id)), submittedPlans.has(String(student._id)), covers.get(String(student._id)))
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
    ...toListItem(student, contextByStudent.get(String(student._id)), submittedPlans.has(String(student._id)), (await coversOf([student])).get(String(student._id))),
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

// --- Req 63: select the mandatory courses to include in the draft -----------------------------

// The draft (Team 4: 404 until it is created, 403 for an Advisor who is not the student's), the
// student's mandatory courses (req 61 minus approved removals) and the term's published offerings
async function loadMandatorySelection(user, studentId, termId) {
  const student = await findAdvisingStudent(studentId);
  const [draftView, mandatory, offerings] = await Promise.all([
    getDraft(student._id, termId, user),
    getMandatoryCandidates(studentId),
    findOfferings({ termId, status: 'published' }),
  ]);
  const offeringsByCode = {};
  for (const offering of offerings) {
    if (!offering.course) continue;
    (offeringsByCode[offering.course.code] ??= []).push({
      offeringId: offering._id,
      courseId: offering.course._id,
      eligibleGroups: offering.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
    });
  }
  const { schedule, hours } = draftView;
  const items = buildMandatorySelection({ mandatory, offeringsByCode, draftCourses: schedule.courses });
  return { schedule, hours, items };
}

function toMandatorySelection({ schedule, hours, items }) {
  return {
    draft: {
      scheduleId: schedule.scheduleId,
      termId: schedule.termId,
      status: schedule.status,
      editable: EDITABLE_STATUSES.includes(schedule.status),
    },
    hours,
    mandatoryCourses: items.map(({ offerings, ...item }) => ({
      ...item,
      offerings: offerings.map(({ offeringId, eligibleGroups }) => ({ offeringId, eligibleGroups })),
    })),
    // Non-mandatory courses already in the draft: mandatory courses should have come first
    otherCourses: schedule.courses.filter((c) => !c.mandatory).map((c) => c.courseCode),
  };
}

export async function getMandatorySelection(user, studentId, termId) {
  return toMandatorySelection(await loadMandatorySelection(user, studentId, termId));
}

// Adds the selected mandatory courses to the draft (all or none) and answers like the GET
export async function selectMandatoryCourses(user, studentId, { termId, courses }) {
  // the draft can't be changed after the term's advising deadline (403), like every draft change
  await assertBeforeDeadline(termId, 'advising');
  const { schedule, hours, items } = await loadMandatorySelection(user, studentId, termId);
  const problem = checkMandatorySelection({
    editable: EDITABLE_STATUSES.includes(schedule.status),
    status: schedule.status,
    items,
    selection: courses,
    hours,
  });
  if (problem) throw new AppError(problem.status, problem.message);

  const rows = courses.map(({ courseCode, offeringId }) => {
    const offering = items.find((i) => i.courseCode === courseCode).offerings
      .find((o) => String(o.offeringId) === String(offeringId));
    return { courseId: offering.courseId, offeringId: offering.offeringId };
  });
  await addMandatoryCourses(schedule.scheduleId, rows, user.id);
  return getMandatorySelection(user, studentId, termId);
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
// Sprint 3: students covered while their advisor is on sick leave -> Map of id -> { coverFor, until }
async function coversOf(students) {
  const open = students
    .map((student) => [student, (student.advisorHistory ?? []).find((entry) => !entry.to && entry.temporary)])
    .filter(([, entry]) => entry);
  const names = new Map();
  for (const id of new Set(open.map(([, entry]) => String(entry.coverFor)))) {
    const advisor = await findUserById(id);
    if (advisor) names.set(id, { fullName: advisor.fullName, gucEmail: advisor.gucEmail });
  }
  return new Map(open.map(([student, entry]) => [String(student._id), { coverFor: names.get(String(entry.coverFor)) ?? null, until: entry.until ?? null }]));
}

function toListItem(student, context, hasSubmittedPlan = false, cover = null) {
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
    // Sprint 3: only while the student is covered for an advisor on sick leave
    ...(cover && { coveringFor: cover }),
  };
}

// --- Req 60: add the bachelor project to an eligible student's schedule -------------------------

const termLabel = (term) => term.name ?? `${term.season} ${term.academicYear}`;

// The student's draft in a term (Team 4; 403 for an Advisor who is not the student's), or null
async function findDraft(student, termId, user) {
  try {
    return await getDraft(student._id, termId, user);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

// The published BACH 800 offering of a term (Team 3), or null
async function findProjectOffering(termId) {
  const offerings = await findOfferings({ termId, status: 'published' });
  return offerings.find((offering) => offering.course && isBachelorProject(offering.course.code)) ?? null;
}

// Everything req 60 decides on: eligibility (req 59), whether the project is passed, and for each
// season the term it means, the project's offering there and the student's draft in it
async function loadBachelorContext(user, studentId) {
  const student = await findAdvisingStudent(studentId);
  const [summary, outcomes, terms] = await Promise.all([
    getAdvisingSummary(studentId),
    getCourseOutcomes(student._id),
    listTerms(),
  ]);
  const choices = await Promise.all(
    BACHELOR_SEASONS.map(async (season) => {
      const term = pickBachelorTerm(terms, season);
      if (!term) return { season, term: null, offering: null, draft: null };
      const [offering, draft] = await Promise.all([findProjectOffering(term._id), findDraft(student, term._id, user)]);
      return { season, term, offering, draft };
    })
  );
  return {
    student,
    eligibility: summary.bachelorEligibility,
    passedProject: (outcomes.passedCodes ?? []).includes(BACHELOR_PROJECT_CODE),
    choices,
  };
}

const hasProject = (draft) => Boolean(draft?.schedule.courses.some((course) => isBachelorProject(course.courseCode)));
const draftSummary = (draft) =>
  draft && {
    status: draft.schedule.status,
    editable: EDITABLE_STATUSES.includes(draft.schedule.status),
    courses: draft.schedule.courses.map(({ courseCode, courseType }) => ({ courseCode, courseType })),
  };

function toBachelorProject({ eligibility, passedProject, choices }) {
  const chosen = choices.find((choice) => hasProject(choice.draft));
  const course = (c) => ({ courseCode: c.courseCode, courseName: c.courseName, creditHours: c.creditHours, courseType: c.courseType });
  let bachelorSemester = null;
  if (chosen) {
    const { core, huma, notAllowed } = splitBachelorCourses(chosen.draft.schedule.courses);
    bachelorSemester = {
      season: chosen.season,
      termId: chosen.term._id,
      termName: termLabel(chosen.term),
      status: chosen.draft.schedule.status,
      project: course(chosen.draft.schedule.courses.find((c) => isBachelorProject(c.courseCode))),
      core: core.map(course),
      huma: huma.map(course),
      notAllowed: notAllowed.map(course),
      problems: bachelorCourseProblems(chosen.draft.schedule.courses),
      // Team 4's hours: allowed is the project's hours, extra the activated extra hours (Team 2)
      hours: chosen.draft.hours,
    };
  }
  return {
    projectCode: BACHELOR_PROJECT_CODE,
    eligible: eligibility.eligible,
    eligibility,
    passedProject,
    limits: { core: BACHELOR_MAX_CORE, huma: BACHELOR_MAX_HUMA },
    seasons: choices.map(({ season, term, offering, draft }) => ({
      season,
      termId: term?._id ?? null,
      termName: term ? termLabel(term) : null,
      offered: Boolean(offering),
      hasDraft: Boolean(draft),
      draftStatus: draft?.schedule.status ?? null,
      editable: Boolean(draft && EDITABLE_STATUSES.includes(draft.schedule.status)),
    })),
    bachelorSemester,
  };
}

// Whether the student can take the project, the Winter and Spring terms it can go in, and the
// bachelor semester once it is in a draft (its courses by kind and the extra-hours limit)
export async function getBachelorProject(user, studentId) {
  return toBachelorProject(await loadBachelorContext(user, studentId));
}

// Adds BACH 800 to the draft of the chosen season's term (creating the draft when there is none),
// through Team 4's create-draft and add-course (so their checks apply too), and answers like the GET
export async function addBachelorProject(user, studentId, { season }) {
  const context = await loadBachelorContext(user, studentId);
  const choice = context.choices.find((c) => c.season === season);
  const current = context.choices.find((c) => hasProject(c.draft));
  const problem = addBachelorProjectBlocker({
    season,
    eligibility: context.eligibility,
    passedProject: context.passedProject,
    bachelorTermName: current ? termLabel(current.term) : null,
    term: choice?.term ? { ...choice.term, name: termLabel(choice.term) } : null,
    offered: Boolean(choice?.offering),
    draft: draftSummary(choice?.draft),
  });
  if (problem) throw new AppError(problem.status, problem.message);

  // No schedule in that term yet: open its draft first, through Team 4's req 62
  if (!choice.draft) await openDraftSchedule(context.student._id, choice.term._id, user);
  await addCourse(context.student._id, choice.term._id, choice.offering._id, user);
  return getBachelorProject(user, studentId);
}

// Used by Team 4 and Team 2 (Shared Contracts): the bachelor semester of a student in a term, or null.
// { allowedHours } is the term's allowance (the project's hours); courses: the draft's other courses
// ({ courseCode, courseType }), for the 2 core / 2 humanities limit. student: the user document;
// user: who is asking (the student's Advisor or a Coordinator, as Team 4's draft requires).
export async function getBachelorSemester(student, termId, user) {
  const draft = await findDraft(student, termId, user);
  const project = draft?.schedule.courses.find((course) => isBachelorProject(course.courseCode));
  if (!project) return null;
  const courses = draft.schedule.courses
    .filter((course) => !isBachelorProject(course.courseCode))
    .map(({ courseCode, courseType }) => ({ courseCode, courseType }));
  return { allowedHours: project.creditHours, courses };
}
