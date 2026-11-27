// More pending work: fresh accounts, each in a different state of the pending-work dashboard (req 122),
// so every workflow status and request type has students in it even after the original evaluation
// accounts were used for testing. Everything is made through the modules' own services (the same
// checks and notifications as the app), in Spring 2026/2027, the term being advised.
//
//   Advising students (student IDs 64-70xx)
//     Pending Approval          two pending extra-hours requests
//     Awaiting Payment Choice   approved extra hours: one wallet with enough money, one without
//     Deferred                  approved extra hours added to the next installment
//     Ready to Process          approved extra hours paid from the wallet
//     Draft                     an incomplete draft (a course without slots)
//     Ready for Student Review  a complete draft marked ready
//     Change Request Pending    ready, then the student asked to change a tutorial
//     Reopened                  processed, then reopened with a reason
//     Not Started + requests    a pending mandatory-course removal; a pending exit exam
//   Normal students (64-702x, in CSEN 3's Spring groups, or another Spring study group if those are gone)
//     Schedule Not Assigned, Swap Request Open, Swap Expired
//   Notifications for all of them, their Advisors and the Coordinator (reqs 117, 119, 120)
//
// Only adds what is missing (an account that exists is left as it is), so running it again changes
// nothing. Run after npm run seed:all:   node seed/pending-work.seed.js
// Every account's password is Password1234!
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot, TutorialGroup, LectureGroup } from '../src/modules/schedules/schedules.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { summarizeOutcomes } from '../src/modules/academic-records/academic-records.rules.js';
import { createRemovalRequest } from '../src/modules/mandatory-removals/mandatory-removals.service.js';
import { assignStudents, processSchedule, reopenSchedule } from '../src/modules/schedules/schedules.service.js';
import { openDraftSchedule, addCourse, removeCourse, getDraft, getReadiness, markReady, saveDraft } from '../src/modules/advisingSchedules/advisingSchedules.service.js';
import { getEligibleCourses, getCourseSlots, assignCourseSlots } from '../src/modules/eligible-courses/eligible-courses.service.js';
import { getMandatorySelection, selectMandatoryCourses } from '../src/modules/advising/advising.service.js';
import { requestSlotChange } from '../src/modules/slot-changes/slot-changes.service.js';
import { submitSwapRequest } from '../src/modules/swaps/swaps.service.js';
import { createRequest as createExtraHours, decideRequest as decideExtraHours } from '../src/modules/extra-hours/extra-hours.service.js';
import { createFinancialRecordForApprovedRequest, payWithWallet, deferToNextInstallment } from '../src/modules/payments/payments.service.js';
import { createCheckout, handleEvent } from '../src/modules/gateway/gateway.service.js';
import { getStripe } from '../src/config/stripe.js';
import { createRequest as createExitExam } from '../src/modules/exit-exams/exit-exams.service.js';

const PASSWORD = 'Password1234!';
const DAY = 24 * 60 * 60 * 1000;

// --- The accounts ------------------------------------------------------------------------------------

// [name, email user, student ID, major, semester, advisor email, grades, overrides, what to build]
const ADVISING = [
  ['Laila Mansour', 'laila.mansour', '64-7001', 'CSEN', 9, 'advisor@guc.edu.eg', null, 'extra-pending'],
  ['Hazem Ragab', 'hazem.ragab', '64-7002', 'DMET', 9, 'sara.mahmoud@guc.edu.eg', null, 'extra-pending'],
  ['Nourhan Adel', 'nourhan.adel', '64-7003', 'CSEN', 9, 'hossam.fawzy@guc.edu.eg', null, 'extra-awaiting-rich'],
  ['Ziad Kamel', 'ziad.kamel', '64-7004', 'DMET', 9, 'nadine.saleh@guc.edu.eg', null, 'extra-awaiting-poor'],
  ['Mona Saeed', 'mona.saeed', '64-7005', 'CSEN', 9, 'advisor2@guc.edu.eg', null, 'extra-deferred'],
  ['Karim Wahba', 'karim.wahba', '64-7006', 'DMET', 9, 'advisor@guc.edu.eg', null, 'extra-paid'],
  ['Rana Helmy', 'rana.helmy', '64-7007', 'CSEN', 3, 'nadine.saleh@guc.edu.eg', null, 'draft'],
  ['Omar Fekry', 'omar.fekry', '64-7008', 'DMET', 5, 'sara.mahmoud@guc.edu.eg', null, 'ready'],
  ['Youssef Adly', 'youssef.adly', '64-7009', 'DMET', 5, 'advisor2@guc.edu.eg', null, 'change-request'],
  ['Salma Ezz', 'salma.ezz', '64-7010', 'CSEN', 3, 'hossam.fawzy@guc.edu.eg', null, 'reopened'],
  ['Habiba Nour', 'habiba.nour', '64-7011', 'CSEN', 5, 'advisor@guc.edu.eg', { 'CSEN 301': [['F', 'Regular']] }, 'removal'],
  ['Tarek Samy', 'tarek.samy', '64-7012', 'CSEN', 9, 'sara.mahmoud@guc.edu.eg', { 'CSEN 702': [['F', 'Regular']] }, 'exit-exam'],
];
// [name, email user, student ID, what to build] (CSEN semester 3, the study group with Spring groups)
const NORMAL = [
  ['Nada Gamal', 'nada.gamal', '64-7021', 'unassigned'],
  ['Mostafa Reda', 'mostafa.reda', '64-7022', 'swap-open'],
  ['Yasmin Fouad', 'yasmin.fouad', '64-7023', 'swap-expired'],
];

// --- Helpers (as in evaluation.seed.js and evaluation-scenario.seed.js) ---------------------------------

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role, studentType: u.studentType });
const idOf = (doc) => String(doc?.requestId ?? doc?.id ?? doc?._id);
const backdate = (Model, id, daysAgo) =>
  Model.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { $set: { createdAt: new Date(Date.now() - daysAgo * DAY) } });

const GRADES = ['A', 'A-', 'B+', 'A+', 'B', 'A-'];
const LANGUAGE_COURSES = { 1: ['AS 102', 'DE 101'], 2: ['SM 101', 'DE 202'], 3: ['DE 303', 'RPW 401'], 4: ['DE 404', 'CPS 402'] };
function termOfSemester(semester, current) {
  const back = current - semester;
  const startYear = 2026 - Math.ceil(back / 2);
  return { academicYear: `${startYear}/${startYear + 1}`, season: back % 2 === 1 ? 'Spring' : 'Winter' };
}
// Every core course of the earlier semesters and the language courses, with good grades
function buildEntries(major, currentSemester, overrides, coursesByCode) {
  const entries = [];
  let n = 0;
  for (let semester = 1; semester < currentSemester; semester++) {
    const codes = [
      ...[...coursesByCode.values()]
        .filter((c) => c.courseType !== 'elective' && c.recommendedFor.some((r) => r.major === major && r.semester === semester))
        .map((c) => c.code)
        .sort(),
      ...(LANGUAGE_COURSES[semester] ?? []),
    ];
    for (const code of codes) {
      const course = coursesByCode.get(code);
      if (!course || code === 'BACH 800') continue;
      for (const [grade, attempt] of overrides?.[code] ?? [[GRADES[n++ % GRADES.length], 'Regular']]) {
        entries.push({
          course: course._id, courseCode: course.code, courseName: course.name, creditHours: course.creditHours,
          ...termOfSemester(semester, currentSemester), attempt, grade,
        });
      }
    }
  }
  return entries;
}

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const overlap = (a, b) => a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

// A lecture, tutorial and lab group of one course that fit together (no full slot, no clash)
function pickGroups(courseSlots, course, preferred) {
  const offering = courseSlots.offerings.find((o) => String(o.offeringId) === String(courseSlots.inDraft?.offeringId)) ?? courseSlots.offerings[0];
  if (!offering) return null;
  const ok = (group) => group.meetings.every((m) => !m.full && !m.clashes.length);
  const free = (groups, taken) => groups.filter((g) => ok(g) && !g.meetings.some((m) => taken.some((t) => overlap(t, m))));
  const order = (groups) => [...groups].sort((a, b) => Number(b.groupNumber === preferred) - Number(a.groupNumber === preferred) || a.groupNumber - b.groupNumber);
  const needs = { Tutorial: course.tutorialHours > 0, Lab: course.labHours > 0 };
  const lectures = course.lectureHours > 0 ? order(offering.lectureGroups.filter(ok)) : [{ meetings: [], sections: offering.sections, groupNumber: null }];
  for (const lecture of lectures) {
    const taken = [...lecture.meetings];
    const sections = [...(lecture.sections ?? []), ...(course.lectureHours > 0 ? [] : offering.sections)];
    const tutorials = needs.Tutorial ? order(free(sections.filter((s) => s.type === 'Tutorial'), taken)) : [null];
    for (const tutorial of tutorials) {
      const withTutorial = [...taken, ...(tutorial?.meetings ?? [])];
      const labs = needs.Lab ? order(free(sections.filter((s) => s.type === 'Lab'), withTutorial)) : [null];
      if (!labs.length) continue;
      return [lecture, tutorial, labs[0]].filter((g) => g && g.meetings.length).flatMap((g) => g.meetings.map((m) => String(m.slotId)));
    }
  }
  return null;
}

// The student's draft in the term through the advising services: mandatory courses, then eligible
// ones while the hours allow, each with its slots. leaveUnassigned: the last course keeps no slots.
async function buildDraft(student, advisor, term, { leaveUnassigned = false, maxCourses = 6 } = {}) {
  const user = asUser(advisor);
  const termId = String(term._id);
  const sid = student.studentId;
  if (!(await Schedule.exists({ student: student._id, termId: term._id }))) await openDraftSchedule(String(student._id), termId, user);
  const forMajor = (offerings) => offerings.find((o) => (o.eligibleGroups ?? []).some((g) => g.major === student.major)) ?? offerings[0];

  const selection = await getMandatorySelection(user, sid, termId);
  const due = selection.mandatoryCourses.filter((c) => !c.inDraft && c.offerings.length);
  if (due.length) {
    await selectMandatoryCourses(user, sid, { termId, courses: due.map((c) => ({ courseCode: c.courseCode, offeringId: String(forMajor(c.offerings).offeringId) })) });
  }
  const RANK = { current: 0, future: 1, noFixedSemester: 2 };
  const eligible = await getEligibleCourses(user, sid, termId);
  const ranked = eligible.courses.filter((c) => c.progression in RANK).map((c, i) => ({ ...c, i }))
    .sort((a, b) => RANK[a.progression] - RANK[b.progression] || a.i - b.i);
  for (const course of ranked) {
    if (course.courseCode === 'BACH 800') continue; // added only through the bachelor project (req 60)
    const draft = await getDraft(String(student._id), termId, user);
    if (draft.schedule.courses.length >= maxCourses) break;
    if (draft.schedule.courses.some((c) => c.courseCode === course.courseCode)) continue;
    if (draft.hours.limit != null && course.creditHours > draft.hours.remaining) continue;
    const offering = forMajor(course.offerings);
    if (offering) await addCourse(String(student._id), termId, String(offering.offeringId), user).catch(() => null);
  }

  const draft = await getDraft(String(student._id), termId, user);
  const preferred = (Number(sid.replace(/\D/g, '')) % 3) + 1;
  const courses = draft.schedule.courses.filter((c) => !c.slots?.length);
  const assigned = [];
  for (const [i, c] of courses.entries()) {
    if (leaveUnassigned && i === courses.length - 1) break;
    const catalogue = await Course.findOne({ code: c.courseCode }).lean();
    const slotIds = pickGroups(await getCourseSlots(user, sid, { termId, courseCode: c.courseCode }), catalogue, preferred);
    if (!slotIds) continue;
    await assignCourseSlots(user, sid, { termId, courseCode: c.courseCode, slotIds });
    assigned.push(c.courseCode);
  }
  if (!leaveUnassigned) {
    for (const c of (await getDraft(String(student._id), termId, user)).schedule.courses) {
      if (!c.mandatory && !assigned.includes(c.courseCode) && !c.slots?.length) await removeCourse(String(student._id), termId, String(c.courseId), user);
    }
  }
  await saveDraft(String(student._id), termId, user);
  return getDraft(String(student._id), termId, user);
}

// A Stripe test-mode card payment for a checkout (the gateway's webhook handler records it)
async function payByCard(checkout) {
  const stripe = getStripe();
  let intent;
  try {
    intent = await stripe.paymentIntents.confirm(checkout.sessionId, { payment_method: 'pm_card_visa', return_url: 'http://localhost:5173/payment-requests' });
  } catch {
    intent = await stripe.paymentIntents.retrieve(checkout.sessionId);
  }
  await handleEvent({ type: intent.status === 'succeeded' ? 'payment_intent.succeeded' : 'payment_intent.payment_failed', data: { object: intent } });
  return intent.status;
}
async function topUp(student, amountEgp) {
  const { checkout } = await createCheckout(asUser(student), { purpose: 'wallet_top_up', amount: amountEgp * 100 });
  return payByCard(checkout);
}

// One Spring course of the student's major they have not taken
async function springCourse(student, spring) {
  const record = await AcademicRecord.findOne({ student: student._id }).lean();
  const taken = new Set((record?.entries ?? []).map((e) => e.courseCode));
  const offered = await CourseOffering.distinct('course', { term: spring._id, status: 'published' });
  const courses = await Course.find({ _id: { $in: offered }, deletedAt: null, courseType: { $ne: 'huma' }, 'recommendedFor.major': student.major }).sort({ code: 1 }).lean();
  const course = courses.find((c) => !taken.has(c.code) && c.code !== 'BACH 800' && c.creditHours <= 4);
  if (!course) throw new Error(`no Spring course left for ${student.studentId}`);
  return course;
}

// --- Building each state ---------------------------------------------------------------------------

async function extraHoursCase(student, spring, outcome, coordinator) {
  const advisor = asUser(student.advisorId);
  const course = await springCourse(student, spring);
  const request = await createExtraHours(advisor, { studentId: student.studentId, termId: String(spring._id), courses: [String(course._id)], requestedHours: course.creditHours });
  const id = idOf(request);
  await backdate(ExtraHoursRequest, id, 2 + (Number(student.studentId.slice(-1)) % 5));
  if (outcome === 'extra-pending') return `${course.code} extra hours pending the Coordinator's decision`;

  await decideExtraHours(asUser(coordinator), id, { decision: 'Approved', note: 'Approved: the student graduates this year and stays within 34 hours.' });
  const recordId = idOf(await createFinancialRecordForApprovedRequest(id));
  const user = asUser(student);
  if (outcome === 'extra-awaiting-rich') return `${course.code} approved, waiting for the payment choice (wallet topped up: ${await topUp(student, 20000)})`;
  if (outcome === 'extra-awaiting-poor') return `${course.code} approved, waiting for the payment choice (empty wallet: card or next installment)`;
  if (outcome === 'extra-deferred') {
    await deferToNextInstallment(recordId, user);
    return `${course.code} approved and added to the next installment`;
  }
  // extra-paid
  await topUp(student, 20000);
  await payWithWallet(recordId, user);
  return `${course.code} approved and paid from the wallet: ready to process`;
}

async function scheduleCase(student, spring, outcome) {
  const advisor = student.advisorId;
  const staff = asUser(advisor);
  const draft = await buildDraft(student, advisor, spring, { leaveUnassigned: outcome === 'draft', maxCourses: outcome === 'draft' ? 4 : 6 });
  const summary = `${draft.schedule.courses.length} courses, ${draft.hours.selected}/${draft.hours.limit} h`;
  if (outcome === 'draft') return `Draft (${summary}, the last course without slots)`;

  const readiness = await getReadiness(String(student._id), String(spring._id), staff);
  if (readiness.blocking.length) return `left a Draft: ${readiness.blocking.map((b) => b.message).join('; ')}`;
  await markReady(String(student._id), String(spring._id), staff);
  if (outcome === 'ready') return `Ready for Student Review (${summary})`;

  const schedule = await Schedule.findOne({ student: student._id, termId: spring._id }).lean();
  if (outcome === 'change-request') {
    const rows = await ScheduleSlot.find({ scheduleId: schedule._id }).lean();
    const tutorial = await Slot.findOne({ _id: { $in: rows.map((r) => r.slotId) }, type: 'Tutorial' }).populate('course', 'code').lean();
    if (!tutorial) return `Ready for Student Review (${summary}); no tutorial to ask about`;
    await requestSlotChange(asUser(student), { slotId: String(tutorial._id), preferenceNote: 'This tutorial clashes with my training; any Sunday or Monday group works.' });
    return `Ready for Student Review, then a slot change for ${tutorial.course.code} Tutorial ${tutorial.groupNumber} (pending)`;
  }
  // reopened
  await processSchedule(String(schedule._id), staff);
  await reopenSchedule(String(schedule._id), 'A tutorial she was placed in moved to a new time; her week needs a different group.', staff);
  return `Processed, then Reopened with a reason (${summary})`;
}

async function removalCase(student) {
  const request = await createRemovalRequest(asUser(student.advisorId), {
    studentId: student.studentId, courseCode: 'CSEN 301', reason: 'first_makeup',
    details: 'Habiba failed CSEN 301 in the regular exam and will sit the first makeup instead of retaking the course this term.',
  });
  return `mandatory-course removal of CSEN 301 (first makeup) pending, ${idOf(request)}`;
}

async function exitExamCase(student) {
  const course = await Course.findOne({ code: 'CSEN 702' }).lean();
  await createExitExam(asUser(student.advisorId), {
    studentId: student.studentId, courseId: String(course._id), reason: 'not_offered',
    explanation: 'CSEN 702 is only offered in Winter, and the student\'s last semester is a Spring term.',
  });
  return 'exit exam for CSEN 702 pending';
}

// The Spring study group the normal students go in: CSEN 3 (spring-term.seed.js makes it), or else any
// Spring lecture group with at least two tutorial groups (a database where CSEN 3's were removed)
async function swapCohort(spring) {
  const lectures = await LectureGroup.find({ termId: spring._id }).lean();
  lectures.sort((a, b) => Number(!(b.major === 'CSEN' && b.semester === 3)) - Number(!(a.major === 'CSEN' && a.semester === 3)));
  for (const lecture of lectures) {
    const groups = await TutorialGroup.find({ lectureGroupId: lecture._id }).sort({ tutorialNum: 1 }).lean();
    if (groups.length >= 2) return { major: lecture.major, semester: lecture.semester, groups };
  }
  return null;
}

async function normalCase(student, spring, outcome, coordinator, cohort) {
  if (outcome === 'unassigned') return 'no Spring group: assign one in Schedule templates (req 30)';
  if (!cohort) throw new Error('Spring has no study group with two tutorial groups: run seed/spring-term.seed.js first');
  const ids = cohort.groups.map((g) => String(g._id));
  const name = (i) => `T${cohort.groups[i].tutorialNum}`;
  const where = `Spring ${cohort.major} ${cohort.semester}`;
  // open: from the first group to the last; expired: from the second group to the first
  const [home, wanted] = outcome === 'swap-open' ? [0, ids.length - 1] : [1, 0];
  await assignStudents({ termId: String(spring._id), tutorialGroupId: ids[home], studentIds: [String(student._id)] }, String(coordinator._id));
  const request = await submitSwapRequest(asUser(student), { desiredGroupIds: [ids[wanted]] });
  if (outcome === 'swap-open') return `in ${where} ${name(home)}, open swap request for ${name(wanted)}`;
  // The swap deadline passed with nobody taking it: the request is closed as Expired
  await SwapRequest.updateOne({ _id: idOf(request) }, { $set: { status: 'Expired' } });
  await backdate(SwapRequest, idOf(request), 9);
  return `in ${where} ${name(home)}, a swap request for ${name(wanted)} that expired`;
}

// --- Notifications (reqs 117, 119, 120) ---------------------------------------------------------------

async function notifications(created, coordinator) {
  const rows = [];
  const add = (user, type, title, message, daysAgo, read = false) =>
    rows.push({ user: user._id, type, title, message, read, createdAt: new Date(Date.now() - daysAgo * DAY), updatedAt: new Date() });
  for (const { student, outcome } of created) {
    if (await Notification.exists({ user: student._id, title: 'Welcome to Advisely' })) continue;
    add(student, 'general', 'Welcome to Advisely', 'Your account is ready. Your schedule, requests and payments are all on this site.', 20, true);
    if (student.studentType === 'advising' && student.advisorId) {
      add(student, 'general', 'Advisor assigned', `${student.advisorId.fullName} (${student.advisorId.gucEmail}) is your advisor this term.`, 18, true);
      add(student.advisorId, 'general', 'New advising student', `${student.fullName} (${student.studentId}) was assigned to you.`, 18, outcome === 'draft');
    }
    if (outcome === 'removal') {
      add(coordinator, 'general', 'Mandatory-course removal needs a decision', `${student.advisorId.fullName} asked to remove CSEN 301 for ${student.fullName} (${student.studentId}).`, 1);
    }
    if (outcome === 'exit-exam') {
      add(coordinator, 'general', 'Exit-exam request needs a decision', `${student.advisorId.fullName} requested an exit exam in CSEN 702 for ${student.fullName} (${student.studentId}).`, 1);
    }
    if (outcome === 'extra-pending') {
      add(coordinator, 'general', 'Extra-hours request needs a decision', `${student.advisorId.fullName} requested extra hours for ${student.fullName} (${student.studentId}).`, 2);
    }
    if (outcome === 'swap-expired') {
      add(student, 'general', 'Swap request expired', 'The swap deadline passed before another student took your request. You stay in your current group.', 8);
    }
  }
  if (rows.length) await Notification.collection.insertMany(rows);
  return `${rows.length} notifications (the services added their own for each decision, swap and slot change)`;
}

// --- Run ------------------------------------------------------------------------------------------------

async function seed() {
  await connectDB();
  const [spring, coordinator, courses] = await Promise.all([
    AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' }),
    User.findOne({ role: 'coordinator', isActive: true }),
    Course.find({ deletedAt: null }).lean(),
  ]);
  if (!spring || !coordinator || !courses.length) throw new Error('Run npm run seed:all first (Spring 2026/2027, the coordinator and the courses are missing)');
  const coursesByCode = new Map(courses.map((c) => [c.code, c]));
  const created = [];
  const problems = [];

  const run = async (label, action) => {
    try {
      console.log(`done     ${label}: ${await action()}`);
    } catch (err) {
      problems.push(`${label}: ${err.message}`);
      console.log(`PROBLEM  ${label}: ${err.message}`);
    }
  };

  for (const [fullName, user, studentId, major, semester, advisorEmail, overrides, outcome] of ADVISING) {
    if (await User.exists({ studentId })) {
      console.log(`exists   ${studentId} ${fullName}`);
      continue;
    }
    const advisor = await User.findOne({ gucEmail: advisorEmail });
    const entries = buildEntries(major, semester, overrides, coursesByCode);
    const { gpa } = summarizeOutcomes(entries);
    const student = await User.create({
      fullName, gucEmail: `${user}@student.guc.edu.eg`, studentId, password: PASSWORD, role: 'student', studentType: 'advising',
      faculty: 'MET', major, currentSemester: semester, academicStanding: 'good_standing', isActive: true,
      advisingReasons: overrides ? ['failed_courses'] : ['transfer'], gpa: Math.round(gpa * 100) / 100,
      advisorId: advisor._id, advisorHistory: [{ advisor: advisor._id, assignedBy: coordinator._id, to: null }],
    });
    await AcademicRecord.create({ student: student._id, studentId, entries });
    const full = await User.findById(student._id).populate('advisorId');
    created.push({ student: full, outcome });
    await run(`${studentId} ${fullName} (${advisor.fullName})`, () =>
      outcome.startsWith('extra') ? extraHoursCase(full, spring, outcome, coordinator)
        : outcome === 'removal' ? removalCase(full)
          : outcome === 'exit-exam' ? exitExamCase(full)
            : scheduleCase(full, spring, outcome));
  }

  const cohort = await swapCohort(spring);
  for (const [fullName, user, studentId, outcome] of NORMAL) {
    if (await User.exists({ studentId })) {
      console.log(`exists   ${studentId} ${fullName}`);
      continue;
    }
    const student = await User.create({
      fullName, gucEmail: `${user}@student.guc.edu.eg`, studentId, password: PASSWORD, role: 'student', studentType: 'normal',
      faculty: 'MET', major: cohort?.major ?? 'CSEN', currentSemester: cohort?.semester ?? 3, academicStanding: 'good_standing', gpa: 2.3, isActive: true,
    });
    created.push({ student, outcome });
    await run(`${studentId} ${fullName} (normal)`, () => normalCase(student, spring, outcome, coordinator, cohort));
  }

  await run('notifications', () => notifications(created, coordinator));
  console.log(problems.length ? `\n${problems.length} problem(s):\n  ${problems.join('\n  ')}` : '\nPending-work accounts ready. Every password: Password1234!');
  if (problems.length) process.exitCode = 1;
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
