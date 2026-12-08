// Service: exam schedules and exam clashes.
//   - The administrator enters a term's midterms, finals and make-up finals, may swap two exams when
//     the swap creates no new clash, and publishes the schedule; coordinators see it and the clash
//     report. An exam never clashes for a whole major and semester. A published schedule can still
//     change: the registered students are told, and the clash cases follow (new clashes open a case,
//     clashes that are gone are resolved, arranged alternate midterms and make-ups move with their exam).
//   - Publishing midterms or finals opens a clash case for every advising student with two (or
//     more) exams at the same time. The student or their advisor chooses how to sit them; back-to-back
//     is approved by the coordinator (who assigns the hall); the alternatives are arranged at once.
//   - Every student has a personal exam timetable (on screen and as a PDF) with the arrangements.
// Data of other modules comes through their services: terms, courses, offerings, schedules, users.
import Exam from './exams.model.js';
import ExamPeriod from './exam-periods.model.js';
import ClashCase from './clash-cases.model.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { getCourseByCode, getCoursesByIds, findCoursesRequiring } from '../courses/courses.service.js';
import { findOfferings } from '../courseOfferings/courseOfferings.service.js';
import { listTermRegistrations, getProcessedCourses } from '../schedules/schedules.service.js';
import { findUserById, findStudents, findActiveCoordinators } from '../users/users.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { sendNotificationEmail } from '../../shared/services/email.service.js';
import { renderTablesPdf } from '../../shared/services/pdf.service.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import {
  CLASH_KINDS, KIND_LABEL, DEFAULT_DURATION, LAST_YEAR_SEMESTER,
  endTime, to12Hour, cohortClashes, cohortConflicts, cohortConflictText, studentClashes, swapTimes, clashDiff, groupKey,
  caseStatus, choiceDeadline, choiceOpen, reminderDue, resolutionPlans, describePlan,
  alternateMidtermConflicts, newConflicts, arrangementConflictText,
  notificationText, arrangedEmail,
} from './exams.rules.js';

const STAFF = ['coordinator', 'administrator'];
const termName = (term) => (term ? `${term.season} ${term.academicYear}` : '');

// --- Helpers ----------------------------------------------------------------------------------

// One exam as the API shows it (course populated: code, name, recommendedFor)
function examView(exam) {
  const course = exam.course ?? {};
  return {
    id: exam._id,
    kind: exam.kind,
    courseId: course._id ?? exam.course,
    courseCode: course.code ?? '',
    courseName: course.name ?? '',
    date: exam.date,
    startTime: exam.startTime,
    endTime: endTime(exam.startTime, exam.durationMinutes),
    durationMinutes: exam.durationMinutes,
    // The majors and semesters whose students take the course (from the curriculum)
    cohorts: (course.recommendedFor ?? []).filter((r) => r.semester != null).map((r) => ({ major: r.major, semester: r.semester })),
  };
}

const brief = (e) => ({ id: e.id, kind: e.kind, courseId: e.courseId, courseCode: e.courseCode, courseName: e.courseName, date: e.date, startTime: e.startTime, endTime: e.endTime, durationMinutes: e.durationMinutes });

async function loadExams(termId, kinds) {
  const exams = await Exam.find({ term: termId, kind: { $in: [].concat(kinds) } })
    .populate('course', 'code name recommendedFor')
    .sort({ date: 1, startTime: 1 })
    .lean();
  return exams.map(examView);
}

async function publishedKinds(termId) {
  return (await ExamPeriod.find({ term: termId }).select('kind publishedAt').lean());
}

async function assertNotPublished(termId, kind) {
  if (await ExamPeriod.exists({ term: termId, kind })) {
    throw new ConflictError(`The ${KIND_LABEL[kind].toLowerCase()} schedule is already published and can no longer be changed`);
  }
}

async function getExam(id) {
  const exam = await Exam.findById(id).populate('course', 'code name recommendedFor').lean();
  if (!exam) throw new NotFoundError('Exam not found');
  return exam;
}

// Only advising students have exam clashes: normal students sort out their own exams
const advisingOnly = (registrations) => registrations.filter((r) => r.studentType === 'advising');

const studentBrief = (s) => s && ({
  id: s._id, fullName: s.fullName, studentId: s.studentId, studentType: s.studentType,
  advisor: s.advisorId?.fullName ? { id: s.advisorId._id, fullName: s.advisorId.fullName } : null,
});

async function studentsById(ids) {
  const students = await findStudents({ _id: { $in: [...new Set(ids.map(String))] } });
  return new Map(students.map((s) => [String(s._id), s]));
}

// Notifications never make the action fail: it is already saved
async function tell(userId, content) {
  if (!userId) return;
  try {
    await notifyUser(userId, content);
  } catch (err) {
    console.error(`Exam-clash notification failed: ${err.message}`);
  }
}

async function emailStudent(student, email, key) {
  try {
    await sendNotificationEmail({ to: student.gucEmail, ...email, tags: [{ name: 'category', value: 'exam_clash' }], idempotencyKey: key });
  } catch (err) {
    console.error(`Exam-clash email to ${student.studentId} failed: ${err.message}`);
  }
}

// --- Exam schedule (administrator; coordinators read it) ----------------------------------------

// The arranged alternate midterms a change would break (each is sat on its course's final day):
// change(exams) gives the exams of `kind` as they would be after the change
async function arrangementProblems(termId, kind, change) {
  if (!CLASH_KINDS.includes(kind)) return [];
  const cases = await ClashCase.find({ term: termId, kind: 'midterm', resolvedAt: null, 'choice.moved.kind': 'alternate_midterm' }).lean();
  if (!cases.length) return [];
  const [midterms, finals, registrations] = await Promise.all([loadExams(termId, 'midterm'), loadExams(termId, 'final'), listTermRegistrations(termId)]);
  const before = alternateMidtermConflicts({ cases, registrations, midterms, finals });
  const after = alternateMidtermConflicts({
    cases, registrations,
    midterms: kind === 'midterm' ? change(midterms) : midterms,
    finals: kind === 'final' ? change(finals) : finals,
  });
  return newConflicts(before, after);
}

async function assertArrangementsKept(termId, kind, change) {
  const problems = await arrangementProblems(termId, kind, change);
  if (!problems.length) return;
  const people = await studentsById(problems.map((p) => p.student));
  const reasons = arrangementConflictText(problems, (id) => people.get(String(id))?.fullName ?? 'A student');
  throw new ConflictError(`This change would break an arranged alternate midterm: ${reasons.join('; ')}`, reasons);
}

// After a change to a published schedule: the registered students of each changed course are told,
// the clash cases follow the new times, and arranged alternatives move with their exams
async function afterPublishedChange(termId, kind, changes, now = new Date()) {
  if (!(await ExamPeriod.exists({ term: termId, kind }))) return null;
  const registrations = await listTermRegistrations(termId);
  let studentsTold = 0;
  for (const { exam, before, after } of changes) {
    const content = notificationText.examChanged({ exam, before, after });
    for (const reg of registrations.filter((r) => r.courseIds.includes(String(exam.courseId)))) {
      await tell(reg.student, content);
      studentsTold += 1;
    }
  }
  const cases = CLASH_KINDS.includes(kind) ? await syncClashCases(termId, kind, now) : { casesOpened: 0, casesResolved: 0, casesReopened: 0 };
  const arrangementsUpdated = await refreshArrangements(termId, now);
  return { studentsTold, ...cases, arrangementsUpdated };
}

// The clash cases of a published schedule, made to match it: a clash that is gone is resolved (and
// one that comes back is reopened, to choose again); a new clash opens a case
async function syncClashCases(termId, kind, now) {
  const term = await getTermById(termId);
  const [exams, registrations, existing] = await Promise.all([loadExams(termId, kind), listTermRegistrations(termId), ClashCase.find({ term: termId, kind }).lean()]);
  const live = new Set(studentClashes(advisingOnly(registrations), exams).map((c) => `${c.student}|${groupKey(c.exams)}`));
  const examOf = new Map(exams.map((e) => [String(e.id), e]));
  const people = await studentsById(existing.map((c) => c.student));
  let casesResolved = 0;
  let casesReopened = 0;
  for (const c of existing) {
    const clashes = live.has(`${c.student}|${c.examKey}`);
    const student = people.get(String(c.student));
    const own = c.exams.map((id) => examOf.get(String(id))).filter(Boolean);
    const advisorId = student?.advisorId?._id ?? student?.advisorId;
    if (!c.resolvedAt && !clashes) {
      const done = await ClashCase.updateOne(
        { _id: c._id, resolvedAt: null },
        { $set: { resolvedAt: now }, $push: { history: { action: 'resolved', role: 'system', note: 'The exam schedule changed: these exams no longer clash', at: now } } }
      );
      if (!done.modifiedCount) continue;
      casesResolved += 1;
      const content = notificationText.resolved({ kind, exams: own });
      await tell(student?._id, content);
      if (student) await tell(advisorId, { ...content, message: `${student.fullName} (${student.studentId}): ${content.message}` });
    } else if (c.resolvedAt && clashes) {
      const done = await ClashCase.updateOne(
        { _id: c._id, resolvedAt: { $ne: null } },
        {
          $set: { resolvedAt: null, choice: null, decision: null, reminderSentAt: null },
          $push: { history: { action: 'reopened', role: 'system', note: 'The exam schedule changed: these exams clash again', at: now } },
        }
      );
      if (!done.modifiedCount) continue;
      casesReopened += 1;
      const deadline = choiceDeadline(own);
      await tell(student?._id, notificationText.opened({ kind, exams: own, deadline }));
      if (student) await tell(advisorId, notificationText.openedForAdvisor({ kind, exams: own, student, deadline }));
    }
  }
  const casesOpened = await openClashCases(term, kind, now);
  return { casesOpened, casesResolved, casesReopened };
}

// Arranged alternatives follow their exams: an alternate midterm is on its course's final day, a
// make-up final at the make-up's time
async function refreshArrangements(termId, now) {
  const cases = await ClashCase.find({ term: termId, resolvedAt: null, 'choice.moved.0': { $exists: true } }).lean();
  if (!cases.length) return 0;
  const exams = await loadExams(termId, ['final', 'makeup']);
  const source = (m) => exams.find((e) => e.kind === (m.kind === 'alternate_midterm' ? 'final' : 'makeup') && String(e.courseId) === String(m.course));
  const people = await studentsById(cases.map((c) => c.student));
  let updated = 0;
  for (const c of cases) {
    const moved = c.choice.moved.map((m) => {
      const exam = source(m);
      if (!exam) return m;
      return { ...m, date: exam.date, startTime: m.kind === 'makeup' ? exam.startTime : m.startTime ?? null };
    });
    if (moved.every((m, i) => m.date === c.choice.moved[i].date && m.startTime === c.choice.moved[i].startTime)) continue;
    const summary = describePlan({ moved, backToBack: c.choice.backToBack, totalMinutes: c.choice.totalMinutes }, c.kind);
    await ClashCase.updateOne(
      { _id: c._id },
      { $set: { 'choice.moved': moved, 'choice.summary': summary }, $push: { history: { action: 'updated', role: 'system', note: summary, at: now } } }
    );
    updated += 1;
    const student = people.get(String(c.student));
    if (caseStatus(c) === 'Arranged' && student) {
      const content = notificationText.arrangementMoved({ kind: c.kind, summary });
      await tell(student._id, content);
      await tell(student.advisorId?._id ?? student.advisorId, { ...content, message: `${student.fullName} (${student.studentId}): ${content.message}` });
    }
  }
  return updated;
}

const timeOf = (e) => ({ kind: e.kind, date: e.date, startTime: e.startTime });

// A midterm or final may never be at the same time as another exam of the same major and semester
async function assertNoCohortClash(termId, kind, candidate) {
  if (!CLASH_KINDS.includes(kind)) return;
  const conflicts = cohortConflicts(candidate, await loadExams(termId, kind));
  if (conflicts.length) {
    const reasons = cohortConflictText(conflicts);
    throw new ConflictError(`${candidate.courseCode} would clash for a whole major: ${reasons.join('; ')}`, reasons);
  }
}

// A term's exams of one kind, with how many students are registered in each course, and whether
// the schedule is published
export async function listExams({ termId, kind }) {
  const term = await getTermById(termId);
  const [exams, periods, registrations] = await Promise.all([loadExams(termId, kind), publishedKinds(termId), listTermRegistrations(termId)]);
  const registered = new Map();
  for (const reg of registrations) for (const id of reg.courseIds) registered.set(id, (registered.get(id) ?? 0) + 1);
  const period = periods.find((p) => p.kind === kind);
  return {
    term: { id: term._id, name: term.name },
    kind,
    published: Boolean(period),
    publishedAt: period?.publishedAt ?? null,
    defaultDuration: DEFAULT_DURATION[kind],
    exams: exams.map((e) => ({ ...e, registeredStudents: registered.get(String(e.courseId)) ?? 0 })),
  };
}

// Adds a course's exam. The course must be offered in the term, once per kind. After publishing,
// its students are told and the clash cases follow (effects says what happened).
export async function createExam(user, { termId, kind, courseCode, date, startTime, durationMinutes }) {
  await getTermById(termId);
  const course = await getCourseByCode(courseCode);
  if (!(await findOfferings({ termId, courseId: course._id })).length) {
    throw new AppError(400, `${course.code} is not offered in this term`);
  }
  if (await Exam.exists({ term: termId, kind, course: course._id })) {
    throw new ConflictError(`${course.code} already has a ${KIND_LABEL[kind].toLowerCase()} in this term`);
  }
  const minutes = durationMinutes ?? DEFAULT_DURATION[kind];
  const candidate = examView({ _id: null, kind, course, date, startTime, durationMinutes: minutes });
  await assertNoCohortClash(termId, kind, candidate);
  await assertArrangementsKept(termId, kind, (exams) => [...exams, candidate]);
  const exam = await Exam.create({
    term: termId, kind, course: course._id, date, startTime,
    durationMinutes: minutes, createdBy: user.id,
  });
  const view = examView(await getExam(exam._id));
  const effects = await afterPublishedChange(termId, kind, [{ exam: view, before: null, after: timeOf(view) }]);
  return { ...view, effects };
}

// Changes an exam's day, time or length, also after publishing (then its students are told)
export async function updateExam(id, changes) {
  const exam = await getExam(id);
  const before = examView(exam);
  const after = examView({ ...exam, ...changes });
  await assertNoCohortClash(exam.term, exam.kind, after);
  await assertArrangementsKept(exam.term, exam.kind, (exams) => exams.map((e) => (String(e.id) === String(id) ? after : e)));
  await Exam.updateOne({ _id: id }, changes, { runValidators: true });
  const view = examView(await getExam(id));
  const moved = before.date !== view.date || before.startTime !== view.startTime || before.durationMinutes !== view.durationMinutes;
  const effects = moved ? await afterPublishedChange(exam.term, exam.kind, [{ exam: view, before: timeOf(before), after: timeOf(view) }]) : null;
  return { ...view, effects };
}

export async function deleteExam(id) {
  const exam = await getExam(id);
  const view = examView(exam);
  await assertArrangementsKept(exam.term, exam.kind, (exams) => exams.filter((e) => String(e.id) !== String(id)));
  await Exam.deleteOne({ _id: id });
  const effects = await afterPublishedChange(exam.term, exam.kind, [{ exam: view, before: timeOf(view), after: null }]);
  return { deleted: true, id, effects };
}

// Every clash of a term's midterms or finals: inside a curriculum cohort (the schedule is wrong for
// a whole major and semester) and of registered advising students
export async function getClashReport({ termId, kind }) {
  const term = await getTermById(termId);
  const [exams, registrations, periods] = await Promise.all([loadExams(termId, kind), listTermRegistrations(termId).then(advisingOnly), publishedKinds(termId)]);
  const cohorts = cohortClashes(exams);
  const students = studentClashes(registrations, exams);
  const people = await studentsById(students.map((c) => c.student));
  return {
    term: { id: term._id, name: term.name },
    kind,
    published: periods.some((p) => p.kind === kind),
    summary: {
      exams: exams.length,
      cohortClashes: cohorts.length,
      studentClashes: students.length,
      students: new Set(students.map((c) => String(c.student))).size,
    },
    cohortClashes: cohorts.map((c) => ({ major: c.major, semester: c.semester, exams: c.exams.map(brief) })),
    studentClashes: students.map((c) => ({ student: studentBrief(people.get(String(c.student))), exams: c.exams.map(brief) })),
  };
}

// What swapping two exams' times would do, for every major and every registered advising student: the
// clashes it creates and fixes, who is affected, and the arranged alternate midterms it would break.
// The swap is allowed only when it creates nothing new.
export async function checkSwap({ firstId, secondId }) {
  if (String(firstId) === String(secondId)) throw new AppError(400, 'Choose two different exams');
  const [first, second] = [examView(await getExam(firstId)), examView(await getExam(secondId))];
  const firstDoc = await Exam.findById(firstId).select('term kind').lean();
  const secondDoc = await Exam.findById(secondId).select('term kind').lean();
  if (String(firstDoc.term) !== String(secondDoc.term) || first.kind !== second.kind) {
    throw new AppError(400, 'Only two exams of the same term and kind can be swapped');
  }
  const termId = firstDoc.term;

  const [exams, registrations] = await Promise.all([loadExams(termId, first.kind), listTermRegistrations(termId).then(advisingOnly)]);
  const swapped = swapTimes(exams, first.id, second.id);
  const cohort = clashDiff(cohortClashes(exams), cohortClashes(swapped));
  const student = clashDiff(studentClashes(registrations, exams), studentClashes(registrations, swapped));
  // A final that moves also moves the day of that course's arranged alternate midterms
  const arrangementConflicts = await arrangementProblems(termId, first.kind, () => swapped);

  const people = await studentsById([...student.created, ...student.fixed].map((c) => c.student).concat(arrangementConflicts.map((a) => a.student)));
  const studentRow = (c) => ({ student: studentBrief(people.get(String(c.student))), exams: c.exams.map(brief) });
  const affected = registrations.filter((r) => r.courseIds.includes(String(first.courseId)) || r.courseIds.includes(String(second.courseId)));
  const cohortsOf = (e) => e.cohorts.map((c) => `${c.major} ${c.semester}`);
  return {
    first: { ...brief(first), newDate: second.date, newStartTime: second.startTime },
    second: { ...brief(second), newDate: first.date, newStartTime: first.startTime },
    allowed: !cohort.created.length && !student.created.length && !arrangementConflicts.length,
    affectedCohorts: [...new Set([...cohortsOf(first), ...cohortsOf(second)])],
    affectedStudents: affected.length,
    created: {
      cohort: cohort.created.map((c) => ({ major: c.major, semester: c.semester, exams: c.exams.map(brief) })),
      student: student.created.map(studentRow),
    },
    fixed: {
      cohort: cohort.fixed.length,
      student: student.fixed.map(studentRow),
    },
    arrangementConflicts: arrangementConflicts.map((a) => ({ ...a, student: studentBrief(people.get(String(a.student))) })),
  };
}

// Swaps the two exams' times, only when the check allows it (409 with the reasons otherwise)
export async function swapExams({ firstId, secondId }) {
  const check = await checkSwap({ firstId, secondId });
  if (!check.allowed) {
    const reasons = [
      ...check.created.cohort.map((c) => `${c.major} semester ${c.semester} would have ${c.exams.map((e) => e.courseCode).join(' and ')} at the same time`),
      ...check.created.student.map((c) => `${c.student?.fullName ?? 'A student'} (${c.student?.studentId ?? ''}) would have ${c.exams.map((e) => e.courseCode).join(' and ')} at the same time`),
      ...check.arrangementConflicts.map((a) => `${a.student?.fullName ?? 'A student'}'s alternate ${a.courseCode} midterm would fall on a day with ${a.with.join(', ')}`),
    ];
    throw new ConflictError('This swap would create new clashes', reasons);
  }
  await Exam.updateOne({ _id: firstId }, { date: check.second.date, startTime: check.second.startTime });
  await Exam.updateOne({ _id: secondId }, { date: check.first.date, startTime: check.first.startTime });
  const termId = (await Exam.findById(firstId).select('term').lean()).term;
  const effects = await afterPublishedChange(termId, check.first.kind, [
    { exam: check.first, before: timeOf(check.first), after: { kind: check.first.kind, date: check.second.date, startTime: check.second.startTime } },
    { exam: check.second, before: timeOf(check.second), after: { kind: check.second.kind, date: check.first.date, startTime: check.first.startTime } },
  ]);
  return { ...check, effects };
}

// Publishes a schedule; midterms and finals open a clash case for each advising student with a clash
export async function publishSchedule(user, { termId, kind }, now = new Date()) {
  const term = await getTermById(termId);
  await assertNotPublished(termId, kind);
  if (!(await Exam.exists({ term: termId, kind }))) throw new AppError(400, `There are no ${KIND_LABEL[kind].toLowerCase()} exams to publish`);
  try {
    await ExamPeriod.create({ term: termId, kind, publishedAt: now, publishedBy: user.id });
  } catch (err) {
    if (err.code === 11000) throw new ConflictError('This schedule was just published');
    throw err;
  }
  const casesOpened = CLASH_KINDS.includes(kind) ? await openClashCases(term, kind, now) : 0;
  return { term: { id: term._id, name: term.name }, kind, published: true, casesOpened };
}

async function openClashCases(term, kind, now) {
  const [exams, registrations] = await Promise.all([loadExams(term._id, kind), listTermRegistrations(term._id)]);
  const clashes = studentClashes(advisingOnly(registrations), exams);
  const people = await studentsById(clashes.map((c) => c.student));
  let opened = 0;
  for (const clash of clashes) {
    const student = people.get(String(clash.student));
    if (!student) continue;
    try {
      await ClashCase.create({
        term: term._id, kind, student: student._id, exams: clash.exams.map((e) => e.id), examKey: groupKey(clash.exams),
        history: [{ action: 'opened', role: 'system', at: now }],
      });
    } catch (err) {
      if (err.code === 11000) continue;
      throw err;
    }
    opened += 1;
    const deadline = choiceDeadline(clash.exams);
    await tell(student._id, notificationText.opened({ kind, exams: clash.exams.map((e) => ({ ...e, kind })), deadline }));
    await tell(student.advisorId?._id ?? student.advisorId, notificationText.openedForAdvisor({ kind, exams: clash.exams, student, deadline }));
  }
  return opened;
}

// --- Clash cases ------------------------------------------------------------------------------

// Who may see a case: its student, their advisor, coordinators and administrators
function canSee(user, student) {
  if (STAFF.includes(user.role)) return true;
  if (user.role === 'student') return String(student._id) === user.id;
  if (user.role === 'advisor') return String(student.advisorId?._id ?? student.advisorId) === user.id;
  return false;
}

// Who may choose for a case: its student or their advisor
const canChooseFor = (user, student) =>
  (user.role === 'student' && String(student._id) === user.id) ||
  (user.role === 'advisor' && String(student.advisorId?._id ?? student.advisorId) === user.id);

async function loadCase(user, id) {
  const clashCase = await ClashCase.findById(id).populate('term', 'academicYear season').lean();
  if (!clashCase) throw new NotFoundError('Clash case not found');
  const student = (await studentsById([clashCase.student])).get(String(clashCase.student));
  if (!student || !canSee(user, student)) throw new NotFoundError('Clash case not found');
  const exams = (await Exam.find({ _id: { $in: clashCase.exams } }).populate('course', 'code name recommendedFor').lean()).map(examView);
  return { clashCase, student, exams };
}

function caseView({ clashCase, student, exams }, user, today) {
  const status = caseStatus(clashCase);
  const open = choiceOpen(exams, today);
  const mine = user && canChooseFor(user, student);
  return {
    id: clashCase._id,
    kind: clashCase.kind,
    term: { id: clashCase.term?._id ?? clashCase.term, name: termName(clashCase.term) },
    student: studentBrief(student),
    exams: exams.map(brief),
    status,
    deadline: choiceDeadline(exams),
    choiceOpen: open,
    choice: clashCase.choice && {
      planId: clashCase.choice.planId, summary: clashCase.choice.summary, moved: clashCase.choice.moved,
      backToBack: clashCase.choice.backToBack ?? null, totalMinutes: clashCase.choice.totalMinutes ?? null,
      needsApproval: clashCase.choice.needsApproval, note: clashCase.choice.note ?? null,
      byRole: clashCase.choice.byRole, at: clashCase.choice.at,
    },
    decision: clashCase.decision && { hall: clashCase.decision.hall, firstCourseCode: clashCase.decision.firstCourseCode, note: clashCase.decision.note ?? null, at: clashCase.decision.at },
    history: clashCase.history.map((h) => ({ action: h.action, byName: h.byName ?? null, role: h.role, note: h.note ?? null, at: h.at })),
    canChoose: Boolean(mine) && status === 'Open' && open,
    canWithdraw: Boolean(mine) && status === 'Awaiting approval',
    canDecide: user?.role === 'coordinator' && status === 'Awaiting approval',
    resolvedAt: clashCase.resolvedAt ?? null,
    createdAt: clashCase.createdAt,
  };
}

const STATUS_FILTER = {
  Open: { resolvedAt: null, choice: null },
  'Awaiting approval': { resolvedAt: null, 'choice.needsApproval': true, decision: null },
  Arranged: { resolvedAt: null, choice: { $ne: null }, $or: [{ 'choice.needsApproval': false }, { decision: { $ne: null } }] },
  Resolved: { resolvedAt: { $ne: null } },
};

// The cases a user may see: a student's own, an advisor's students', or all (coordinator, admin)
export async function listCases(user, { termId, kind, status } = {}, now = new Date()) {
  const filter = { ...(termId && { term: termId }), ...(kind && { kind }), ...(status && STATUS_FILTER[status]) };
  if (user.role === 'student') filter.student = user.id;
  if (user.role === 'advisor') filter.student = { $in: (await findStudents({ advisorId: user.id })).map((s) => s._id) };
  const cases = await ClashCase.find(filter).populate('term', 'academicYear season').sort({ createdAt: -1 }).lean();
  const [people, exams] = await Promise.all([
    studentsById(cases.map((c) => c.student)),
    Exam.find({ _id: { $in: cases.flatMap((c) => c.exams) } }).populate('course', 'code name recommendedFor').lean(),
  ]);
  const examOf = new Map(exams.map((e) => [String(e._id), examView(e)]));
  const today = cairoCalendarDate(now);
  return cases
    .filter((c) => people.has(String(c.student)))
    .map((c) => caseView({ clashCase: c, student: people.get(String(c.student)), exams: c.exams.map((id) => examOf.get(String(id))).filter(Boolean) }, user, today))
    .sort((a, b) => a.exams[0]?.date?.localeCompare(b.exams[0]?.date) || 0);
}

// Everything the screen needs to decide: the ways to solve the clash, each checked
async function plansFor({ clashCase, student, exams }) {
  const termId = clashCase.term?._id ?? clashCase.term;
  const courses = await getProcessedCourses(student._id, termId);
  const courseIds = new Set(courses.map((c) => String(c.courseId)));
  const allExams = await loadExams(termId, ['midterm', 'final', 'makeup']);
  const own = allExams.filter((e) => courseIds.has(String(e.courseId)) || exams.some((x) => String(x.courseId) === String(e.courseId)));
  const finalOf = new Map(allExams.filter((e) => e.kind === 'final').map((e) => [String(e.courseId), e]));
  const makeupOf = new Map(allExams.filter((e) => e.kind === 'makeup').map((e) => [String(e.courseId), e]));
  // Make-ups the student already sits because of their other arranged final clashes
  const others = await ClashCase.find({ student: student._id, term: termId, kind: 'final', _id: { $ne: clashCase._id }, 'choice.moved.kind': 'makeup' }).lean();
  const otherMakeups = others
    .filter((c) => !['Open', 'Resolved'].includes(caseStatus(c)))
    .flatMap((c) => c.choice.moved.filter((m) => m.kind === 'makeup'))
    .map((m) => makeupOf.get(String(m.course)))
    .filter(Boolean);
  const requiring = await findCoursesRequiring(exams.map((e) => e.courseId));
  const requiredBy = new Map(exams.map((e) => [String(e.courseId), requiring.filter((c) => c.prerequisites.some((p) => String(p) === String(e.courseId))).map((c) => c.code)]));

  return resolutionPlans({
    kind: clashCase.kind,
    clashExams: exams,
    studentExams: own.filter((e) => e.kind !== 'makeup'),
    finalOf, makeupOf, otherMakeups, requiredBy,
    lastYear: (student.currentSemester ?? 0) >= LAST_YEAR_SEMESTER,
  }).map((plan) => ({ ...plan, summary: describePlan(plan, clashCase.kind) }));
}

export async function getCase(user, id, now = new Date()) {
  const loaded = await loadCase(user, id);
  const view = caseView(loaded, user, cairoCalendarDate(now));
  // The options are shown while a choice can still be made (and to staff, to see what was possible)
  const plans = view.status === 'Open' ? await plansFor(loaded) : [];
  return { ...view, plans };
}

const actor = async (user) => (await findUserById(user.id))?.fullName ?? user.name;

// The student or their advisor chooses one of the valid plans (before the deadline)
export async function chooseOption(user, id, { planId, note }, now = new Date()) {
  const loaded = await loadCase(user, id);
  const { clashCase, student, exams } = loaded;
  if (!canChooseFor(user, student)) throw new ForbiddenError('Only the student or their advisor can choose how to sit these exams');
  if (caseStatus(clashCase) !== 'Open') throw new ConflictError('A choice was already made for this clash');
  if (!choiceOpen(exams, cairoCalendarDate(now))) throw new ConflictError(`The deadline to choose (${choiceDeadline(exams)}) has passed. Please contact the coordinator`);

  const plan = (await plansFor(loaded)).find((p) => p.id === planId);
  if (!plan) throw new AppError(400, 'Choose one of the offered options');
  if (!plan.valid) throw new ConflictError(plan.blockers.join('. '), plan.blockers);

  const byName = await actor(user);
  const choice = {
    planId: plan.id, summary: plan.summary,
    moved: plan.moved.map((m) => ({ course: m.courseId, courseCode: m.courseCode, kind: m.kind, date: m.date, startTime: m.startTime })),
    backToBack: plan.backToBack ?? undefined, totalMinutes: plan.totalMinutes ?? undefined,
    needsApproval: plan.needsApproval, note: note?.trim() || undefined, by: user.id, byRole: user.role, at: now,
  };
  const saved = await ClashCase.findOneAndUpdate(
    { _id: clashCase._id, choice: null },
    { $set: { choice }, $push: { history: { action: 'chosen', by: user.id, byName, role: user.role, note: plan.summary + (choice.note ? ` (${choice.note})` : ''), at: now } } },
    { returnDocument: 'after' }
  );
  if (!saved) throw new ConflictError('A choice was already made for this clash');

  if (plan.needsApproval) {
    for (const coordinator of await findActiveCoordinators()) {
      await tell(coordinator._id, notificationText.awaitingApproval({ kind: clashCase.kind, student, plan }));
    }
  } else {
    await announceArranged(clashCase, student, plan.summary, null);
  }
  return getCase(user, id, now);
}

async function announceArranged(clashCase, student, summary, hall) {
  const content = notificationText.arranged({ kind: clashCase.kind, summary: hall ? `${summary}, in ${hall}` : summary });
  await tell(student._id, content);
  await tell(student.advisorId?._id ?? student.advisorId, { ...content, message: `${student.fullName} (${student.studentId}): ${content.message}` });
  await emailStudent(student, arrangedEmail({ student, kind: clashCase.kind, summary, hall }), `exam-clash-${clashCase._id}-arranged`);
}

// The student or advisor takes back a back-to-back request that is waiting for approval
export async function withdrawChoice(user, id, now = new Date()) {
  const { clashCase, student } = await loadCase(user, id);
  if (!canChooseFor(user, student)) throw new ForbiddenError('Only the student or their advisor can withdraw this choice');
  if (caseStatus(clashCase) !== 'Awaiting approval') throw new ConflictError('Only a back-to-back request waiting for approval can be withdrawn');
  const byName = await actor(user);
  await ClashCase.updateOne(
    { _id: clashCase._id, decision: null },
    { $set: { choice: null }, $push: { history: { action: 'withdrawn', by: user.id, byName, role: user.role, at: now } } }
  );
  return getCase(user, id, now);
}

// The coordinator approves a back-to-back request (assigning the hall and which exam is first)
// or rejects it, which lets the student choose again
export async function decideCase(user, id, { decision, hall, firstCourseCode, note }, now = new Date()) {
  const { clashCase, student } = await loadCase(user, id);
  if (caseStatus(clashCase) !== 'Awaiting approval') throw new ConflictError('This clash is not waiting for a decision');
  const byName = await actor(user);

  if (decision === 'approve') {
    if (!clashCase.choice.backToBack.includes(firstCourseCode)) throw new AppError(400, `The first exam must be one of ${clashCase.choice.backToBack.join(', ')}`);
    const updated = await ClashCase.findOneAndUpdate(
      { _id: clashCase._id, decision: null, 'choice.planId': clashCase.choice.planId },
      {
        $set: { decision: { hall: hall.trim(), firstCourseCode, note: note?.trim() || undefined, by: user.id, at: now } },
        $push: { history: { action: 'approved', by: user.id, byName, role: user.role, note: `Hall ${hall.trim()}, ${firstCourseCode} first${note?.trim() ? `. ${note.trim()}` : ''}`, at: now } },
      },
      { returnDocument: 'after' }
    );
    if (!updated) throw new ConflictError('This clash was just changed. Refresh and try again');
    const order = [firstCourseCode, ...clashCase.choice.backToBack.filter((c) => c !== firstCourseCode)];
    await announceArranged(clashCase, student, `${order.join(' then ')} back-to-back`, hall.trim());
  } else {
    await ClashCase.updateOne(
      { _id: clashCase._id, decision: null },
      { $set: { choice: null }, $push: { history: { action: 'rejected', by: user.id, byName, role: user.role, note: note?.trim() || undefined, at: now } } }
    );
    const content = notificationText.rejected({ kind: clashCase.kind, note: note?.trim() });
    await tell(student._id, content);
    await tell(student.advisorId?._id ?? student.advisorId, { ...content, message: `${student.fullName} (${student.studentId}): ${content.message}` });
  }
  return getCase(user, id, now);
}

// --- Personal exam timetable --------------------------------------------------------------------

// A student's published midterms and finals of a term, with their clash arrangements applied.
// studentId: the account id (students may only ask for their own; advisors for their students)
export async function getTimetable(user, { termId, studentId }, now = new Date()) {
  const targetId = user.role === 'student' ? user.id : studentId;
  if (!targetId) throw new AppError(400, 'studentId is required');
  const student = (await studentsById([targetId])).get(String(targetId));
  if (!student || !canSee(user, student)) throw new NotFoundError('Student not found');
  const term = await getTermById(termId);

  const [courses, periods, cases] = await Promise.all([
    getProcessedCourses(student._id, termId),
    publishedKinds(termId),
    ClashCase.find({ student: student._id, term: termId, resolvedAt: null }).lean(),
  ]);
  const published = new Set(periods.map((p) => p.kind));
  const courseIds = new Set(courses.map((c) => String(c.courseId)));
  const all = await loadExams(termId, ['midterm', 'final', 'makeup']);
  const today = cairoCalendarDate(now);

  const rows = [];
  for (const exam of all.filter((e) => courseIds.has(String(e.courseId)))) {
    if (exam.kind === 'makeup') continue; // shown only when a final moves there (below)
    if (!published.has(exam.kind)) continue;
    const clash = cases.find((c) => c.kind === exam.kind && c.exams.some((id) => String(id) === String(exam.id)));
    const row = { ...brief(exam), label: KIND_LABEL[exam.kind], note: null, arrangement: null, caseId: clash?._id ?? null };
    if (clash) {
      const status = caseStatus(clash);
      const moved = clash.choice?.moved.find((m) => String(m.course) === String(exam.courseId));
      if (status === 'Open') {
        row.arrangement = 'clash';
        row.note = `Clashes with ${clashCourses(clash, all, exam)}; choose how to sit it by ${choiceDeadline(all.filter((e) => clash.exams.some((id) => String(id) === String(e.id))))}`;
      } else if (moved?.kind === 'alternate_midterm') {
        Object.assign(row, { date: moved.date, startTime: null, endTime: null, arrangement: 'alternate_midterm', label: 'Alternate midterm', note: 'On the day of its final' });
      } else if (moved?.kind === 'makeup') {
        const makeup = all.find((e) => e.kind === 'makeup' && String(e.courseId) === String(exam.courseId));
        Object.assign(row, { ...(makeup && { date: makeup.date, startTime: makeup.startTime, endTime: makeup.endTime, durationMinutes: makeup.durationMinutes }), arrangement: 'makeup', label: 'Make-up final', note: 'Moved from the finals (first week of next semester)' });
      } else if (status === 'Awaiting approval') {
        row.arrangement = 'pending';
        row.note = `Back-to-back with ${clashCourses(clash, all, exam)}, waiting for the coordinator's approval`;
      } else if (!clash.choice?.backToBack?.includes(exam.courseCode)) {
        row.note = `At its scheduled time; ${clash.choice.moved.map((m) => m.courseCode).join(' and ')} moved`;
      } else {
        const order = clash.decision ? [clash.decision.firstCourseCode, ...clash.choice.backToBack.filter((c) => c !== clash.decision.firstCourseCode)] : clash.choice.backToBack;
        const position = order.indexOf(exam.courseCode) + 1;
        row.arrangement = 'back_to_back';
        row.note = `Back-to-back in ${clash.decision?.hall ?? 'the clash hall'}: exam ${position} of ${order.length}, stay supervised between them`;
      }
    }
    rows.push(row);
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99'));
  return {
    term: { id: term._id, name: term.name },
    student: studentBrief(student),
    published: [...published].filter((k) => k !== 'makeup'),
    openClashes: cases.filter((c) => caseStatus(c) === 'Open').length,
    today,
    rows,
  };
}

function clashCourses(clash, all, exam) {
  return all.filter((e) => clash.exams.some((id) => String(id) === String(e.id)) && String(e.id) !== String(exam.id)).map((e) => e.courseCode).join(', ');
}

// The timetable as a PDF
export function writeTimetablePdf(timetable, stream) {
  renderTablesPdf(stream, {
    title: 'Exam timetable',
    subtitle: timetable.term.name,
    details: [['Student', `${timetable.student.fullName} (${timetable.student.studentId})`]],
    tables: [{
      columns: [
        { header: 'Day', key: 'date', width: 75 },
        { header: 'Time', key: 'time', width: 95 },
        { header: 'Course', key: 'course', width: 70 },
        { header: 'Exam', key: 'label', width: 85 },
        { header: 'Note', key: 'note', width: 170 },
      ],
      rows: timetable.rows.map((r) => ({
        date: r.date,
        time: r.startTime ? `${to12Hour(r.startTime)} - ${to12Hour(r.endTime)}` : 'With its final',
        course: r.courseCode,
        label: r.label,
        note: r.note ?? '',
      })),
    }],
  });
}

// --- Reminders --------------------------------------------------------------------------------

// Open cases close to their deadline: the student and the advisor are reminded once
export async function runClashReminders(now = new Date()) {
  const today = cairoCalendarDate(now);
  const open = await ClashCase.find({ choice: null, reminderSentAt: null, resolvedAt: null }).lean();
  if (!open.length) return { reminded: 0 };
  const exams = await Exam.find({ _id: { $in: open.flatMap((c) => c.exams) } }).populate('course', 'code name').lean();
  const examOf = new Map(exams.map((e) => [String(e._id), examView(e)]));
  const people = await studentsById(open.map((c) => c.student));
  let reminded = 0;
  for (const c of open) {
    const own = c.exams.map((id) => examOf.get(String(id))).filter(Boolean);
    if (!own.length || !reminderDue(c, own, today)) continue;
    const claimed = await ClashCase.updateOne(
      { _id: c._id, reminderSentAt: null, choice: null, resolvedAt: null },
      { $set: { reminderSentAt: now }, $push: { history: { action: 'reminded', role: 'system', at: now } } }
    );
    if (!claimed.modifiedCount) continue;
    const student = people.get(String(c.student));
    const content = notificationText.reminder({ kind: c.kind, exams: own, deadline: choiceDeadline(own) });
    await tell(student?._id, content);
    if (student) await tell(student.advisorId?._id ?? student.advisorId, { ...content, message: `${student.fullName} (${student.studentId}): ${content.message}` });
    reminded += 1;
  }
  return { reminded };
}

export async function clashReminderJob() {
  const { reminded } = await runClashReminders();
  if (reminded) console.log(`Exam clashes: ${reminded} open case(s) reminded`);
}
