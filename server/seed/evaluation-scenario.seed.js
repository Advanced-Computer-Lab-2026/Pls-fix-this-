// The evaluation scenario: for every Sprint 1 and Sprint 2 requirement, the data that shows it from
// the start, made through the modules' own services (the same checks as the app). It runs last in
// npm run seed:all, after the accounts, the Winter and Spring timetables and the per-account seeds.
//
//   Terms (Team 3)     Winter 2026/2027's advising deadline a month ahead (preferences, drafts, slot
//                      changes, processing are open); Winter 2027/2028, empty, to copy offerings into
//                      (req 24); the reminder test term Summer Round 2 2030/2031 (req 121)
//   Wallets (Team 1)   top-ups by card (Stripe test mode) and a declined attempt, so the wallet has history
//   Winter schedules   advising students in every status (Teams 3-5): no draft, Draft, Ready for
//                      Student Review, Processed, Reopened; with preferences (reqs 57-58)
//   Slot changes       Pending, Approved, Rejected and Withdrawn requests (reqs 40-48)
//   Swaps (Spring)     open, completed and withdrawn whole-schedule swaps (reqs 34-39)
//   Extra hours        Pending, Approved, Rejected, Withdrawn; paid by wallet and by card, deferred, a
//                      failed card payment, refunded and cancelled bills (reqs 83-102)
//   Exit exams         Pending and Rejected (Approved ones come from exitExamPlans.seed.js)
//   Graduation plans   Draft, Submitted, Accepted and Rejected plans (reqs 103-114)
//   Probation          earlier warnings of the other probation students, so the next check emails
//                      only Jennie Ayoub (req 118), then a read-only check of who is due
//
// Every step only adds what is missing, so running it again changes nothing, except the reminder test
// term: its advising deadline is set again from now and its reminders are deleted, so the 3-day (or
// with --reminder=1 the 1-day) reminder goes out again on the next server start.
//   node seed/evaluation-scenario.seed.js                       (npm run seed:all runs it)
//   node seed/evaluation-scenario.seed.js --reminder=1          reminder term due in 20 hours
//   node seed/evaluation-scenario.seed.js --remove-reminder-term   deletes the test term and its reminders
// Every account's password is Password1234!
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import Course from '../src/modules/courses/courses.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import { Schedule, ScheduleSlot, TutorialGroup, LectureGroup } from '../src/modules/schedules/schedules.model.js';
import { SlotChangeRequest } from '../src/modules/slot-changes/slot-changes.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import ExitExamRequest from '../src/modules/exit-exams/exit-exams.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import ProbationWarning from '../src/modules/probation-warnings/probation-warnings.model.js';
import DeadlineReminder from '../src/modules/deadline-reminders/deadline-reminders.model.js';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import MandatoryRemovalRequest from '../src/modules/mandatory-removals/mandatory-removals.model.js';
import { createRemovalRequest } from '../src/modules/mandatory-removals/mandatory-removals.service.js';
import { assignStudents } from '../src/modules/schedules/schedules.service.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import { createTerm, updateTerm } from '../src/modules/academicTerms/academicTerms.service.js';
import { submitMyPreferences } from '../src/modules/schedule-preferences/schedule-preferences.service.js';
import { normalizeSections } from '../src/modules/schedule-preferences/schedule-preferences.rules.js';
import {
  openDraftSchedule, addCourse, removeCourse, getDraft, getReadiness, markReady, saveDraft,
} from '../src/modules/advisingSchedules/advisingSchedules.service.js';
import { getEligibleCourses, getCourseSlots, assignCourseSlots } from '../src/modules/eligible-courses/eligible-courses.service.js';
import { getMandatorySelection, selectMandatoryCourses } from '../src/modules/advising/advising.service.js';
import { processSchedule, reopenSchedule } from '../src/modules/schedules/schedules.service.js';
import {
  requestSlotChange, withdrawSlotChange, decideSlotChange, getSlotChangeAlternatives,
} from '../src/modules/slot-changes/slot-changes.service.js';
import { submitSwapRequest, completeSwapRequest, withdrawSwapRequest } from '../src/modules/swaps/swaps.service.js';
import {
  createRequest as createExtraHours, decideRequest as decideExtraHours, withdrawRequest as withdrawExtraHours,
} from '../src/modules/extra-hours/extra-hours.service.js';
import {
  createFinancialRecordForApprovedRequest, payWithWallet, deferToNextInstallment, refundPayment, cancelDeferredCharge,
} from '../src/modules/payments/payments.service.js';
import { createCheckout, handleEvent } from '../src/modules/gateway/gateway.service.js';
import { getStripe } from '../src/config/stripe.js';
import { createRequest as createExitExam, decideRequest as decideExitExam } from '../src/modules/exit-exams/exit-exams.service.js';
import {
  createPlan, submitPlan, decidePlan, getPlanningOptions,
} from '../src/modules/graduation_plans/graduation_plans.service.js';
import { semesterStandings, warningDue } from '../src/modules/probation-warnings/probation-warnings.rules.js';
import { CHECKLIST } from './evaluation-checklist.js';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const REMINDER_TERM = { academicYear: '2030/2031', season: 'Summer Round 2' };
const ARGS = process.argv.slice(2);

// --- Helpers -----------------------------------------------------------------------------------

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role, studentType: u.studentType });
const byStudentId = (studentId) => User.findOne({ studentId });
const byEmail = (gucEmail) => User.findOne({ gucEmail });
const idOf = (doc) => String(doc?.requestId ?? doc?.id ?? doc?._id);
const problems = [];

async function step(label, action) {
  try {
    const result = await action();
    for (const line of [].concat(result ?? [])) console.log(`done     ${label}: ${line}`);
  } catch (err) {
    problems.push(`${label}: ${err.message}`);
    console.log(`PROBLEM  ${label}: ${err.message}`);
  }
}

// Backdates a document's createdAt (the services always use "now"), so lists and filters by date
// show a spread of submission dates
const backdate = (Model, id, daysAgo) =>
  Model.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { $set: { createdAt: new Date(Date.now() - daysAgo * DAY) } });

// End of a Cairo day (21:59:59 UTC = 23:59:59 Cairo in winter)
const endOfCairoDay = (date) => new Date(`${date.toISOString().slice(0, 10)}T21:59:59Z`);

// --- Terms (Team 3) ------------------------------------------------------------------------------

// Winter 2026/2027: the running term. Preferences can only be given for the current term before its
// advising deadline (req 57), and staff draft actions stop at it too, so it is moved a month ahead.
// Left alone when it is already at least a week away.
async function openWinterAdvising(winter) {
  const deadline = new Date(winter.advisingDeadline);
  if (deadline.getTime() - Date.now() > 7 * DAY) return `advising deadline stays ${deadline.toISOString().slice(0, 10)}`;
  const wanted = endOfCairoDay(new Date(Date.now() + 30 * DAY));
  const latest = new Date(winter.teachingEndDate);
  const advisingDeadline = wanted > latest ? latest : wanted;
  await updateTerm(winter._id, { advisingDeadline });
  return `advising deadline moved to ${advisingDeadline.toISOString().slice(0, 10)} (a month from now)`;
}

// Req 24: an empty next Winter to copy Winter 2026/2027's offerings into
async function copyTargetTerm() {
  const existing = await AcademicTerm.findOne({ academicYear: '2027/2028', season: 'Winter' });
  if (existing) return 'Winter 2027/2028 exists';
  await createTerm({
    academicYear: '2027/2028', season: 'Winter',
    startDate: '2027-09-11', endDate: '2028-01-22', teachingStartDate: '2027-09-18', teachingEndDate: '2028-01-01',
    registrationStartDate: '2027-08-19', registrationEndDate: '2027-09-09',
    advisingDeadline: '2027-09-14T21:59:59Z', swapDeadline: '2027-09-24T21:59:59Z',
  });
  return 'Winter 2027/2028 created with no offerings (copy into it from Winter 2026/2027)';
}

// Every document of any model that points at this term (term / termId), by model name
async function termUsage(termId) {
  const usage = [];
  for (const model of Object.values(mongoose.models)) {
    for (const path of ['term', 'termId']) {
      if (!model.schema.path(path)) continue;
      const count = await model.countDocuments({ [path]: termId });
      if (count && model.modelName !== 'DeadlineReminder') usage.push(`${count} ${model.modelName}`);
    }
  }
  return usage;
}

// Req 121: a clearly named test term whose advising deadline is 3 days (or 1 day) away, so the
// reminder job sends its reminders on the next server start. Its reminders are deleted every run.
async function reminderTerm() {
  const oneDay = ARGS.includes('--reminder=1');
  const advisingDeadline = new Date(Date.now() + (oneDay ? 20 * HOUR : 2 * DAY + 12 * HOUR));
  // Summer Round 2 runs in August of the academic year's second year
  const dates = {
    startDate: '2031-08-02', endDate: '2031-08-30', teachingStartDate: '2031-08-03', teachingEndDate: '2031-08-28',
    registrationStartDate: '2031-07-20', registrationEndDate: '2031-08-01', swapDeadline: '2031-08-10T21:59:59Z',
  };
  let term = await AcademicTerm.findOne(REMINDER_TERM);
  if (!term) term = await createTerm({ ...REMINDER_TERM, ...dates, advisingDeadline });
  else term = await updateTerm(term._id, { advisingDeadline });
  const { deletedCount } = await DeadlineReminder.deleteMany({ term: term._id });
  return `${term.season} ${term.academicYear}: advising deadline ${advisingDeadline.toISOString()} ` +
    `(${oneDay ? '1-day' : '3-day'} reminder due), ${deletedCount} earlier reminders deleted`;
}

async function removeReminderTerm() {
  const term = await AcademicTerm.findOne(REMINDER_TERM);
  if (!term) return 'no reminder test term';
  const usage = await termUsage(term._id);
  if (usage.length) throw new Error(`refused: other data points to the term (${usage.join(', ')})`);
  const { deletedCount } = await DeadlineReminder.deleteMany({ term: term._id });
  await AcademicTerm.deleteOne({ _id: term._id });
  return `deleted ${term.season} ${term.academicYear} and its ${deletedCount} reminders`;
}

// --- Wallets (Team 1) ----------------------------------------------------------------------------

// Card payments go through Stripe (test mode), as on the card page: the gateway opens the checkout
// (a PaymentIntent), Stripe's test card confirms it, and the result is applied by the same handler
// the webhook uses. pm_card_visa is paid; pm_card_chargeDeclined is declined.
async function payByCard(user, checkout, { declined = false } = {}) {
  const stripe = getStripe();
  const intentId = checkout.sessionId;
  let intent;
  try {
    intent = await stripe.paymentIntents.confirm(intentId, {
      payment_method: declined ? 'pm_card_chargeDeclined' : 'pm_card_visa',
      return_url: 'http://localhost:5173/payment-requests',
    });
  } catch (err) {
    intent = await stripe.paymentIntents.retrieve(intentId);
  }
  const type = intent.status === 'succeeded' ? 'payment_intent.succeeded' : 'payment_intent.payment_failed';
  await handleEvent({ type, data: { object: intent } });
  return intent.status === 'succeeded' ? 'paid' : 'failed';
}

// A card top-up of the wallet (or a declined one)
async function topUp(student, amountEgp, declined = false) {
  const user = asUser(student);
  const { checkout } = await createCheckout(user, { purpose: 'wallet_top_up', amount: amountEgp * 100 });
  return payByCard(user, checkout, { declined });
}

// Wallet history: top-ups for the students who pay from their wallet in the checklist, and a declined one
async function walletHistory() {
  const plan = [
    ['52-3001', [[4000]]], // Nadia Fares pays her bill from the wallet in the app (req 91)
    ['52-3003', [[3000]]], // Rana Sobhy's bill is paid from the wallet by the seed
    ['52-3002', [[500], [800, true]]], // Kareem Lotfy: a top-up, then a declined card
    ['58-1003', [[250]]],
    ['61-0874', [[1200]]],
  ];
  const lines = [];
  for (const [studentId, topUps] of plan) {
    const student = await byStudentId(studentId);
    if (!student) continue;
    const wallet = await Wallet.findOne({ student: student._id });
    if (!wallet) {
      lines.push(`${studentId} has no wallet (wallet.seed.js makes them)`);
      continue;
    }
    if (await LedgerEntry.exists({ wallet: wallet._id, source: { $nin: ['opening_balance', 'admin_adjustment'] } })) continue;
    const results = [];
    for (const [amount, declined] of topUps) results.push(`${amount} EGP ${await topUp(student, amount, declined)}`);
    lines.push(`${studentId} ${student.fullName}: top-ups ${results.join(', ')}`);
  }
  return lines.length ? lines : 'already done';
}

// --- Winter schedules in every status (Teams 3, 4, 5) ----------------------------------------------

const PREFERENCES = {
  // Lilian Eskaros's and Youssef Samir's are the ones the earlier databases had
  '58-3012': { preferredDays: [{ day: 'Monday', priority: 1 }, { day: 'Wednesday', priority: 2 }], daysOff: [{ day: 'Thursday', priority: 1 }], note: 'I work on Saturdays.' },
  '58-3130': { preferredDays: [{ day: 'Sunday', priority: 1 }], daysOff: [{ day: 'Thursday', priority: 1 }], preferredTimes: [{ fromSlot: 1, toSlot: 3, priority: 1 }], note: 'I work on Thursday afternoons, so a day off on Thursday would help.' },
  '58-1001': { avoidedTimes: [{ fromSlot: 5, toSlot: 5, priority: 1 }], preferredDays: [{ day: 'Monday', priority: 1 }, { day: 'Wednesday', priority: 2 }], note: 'Please avoid the last period: I commute from 6th of October.' },
  '58-1003': { preferredDays: [{ day: 'Sunday', priority: 1 }, { day: 'Tuesday', priority: 2 }], daysOff: [{ day: 'Thursday', priority: 1 }], note: 'I commute from 6th of October, so early slots are hard for me.' },
};

// Req 57: what the student submitted for Winter (the advisor sees it while building, req 58)
async function preferences(winter) {
  const lines = [];
  for (const [studentId, body] of Object.entries(PREFERENCES)) {
    const student = await byStudentId(studentId);
    if (!student || await SchedulePreference.exists({ student: student._id, term: winter._id })) continue;
    const { note, ...sections } = body;
    await submitMyPreferences(asUser(student), String(winter._id), { sections: normalizeSections(sections), note });
    lines.push(`${studentId} ${student.fullName} submitted Winter preferences`);
  }
  return lines.length ? lines : 'already submitted';
}

const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const overlap = (a, b) => a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

// Req 75-76: the lecture, tutorial and lab groups of one course that fit the student's week: every
// meeting has a seat and clashes with nothing already in the schedule. Tries the student's own
// tutorial group number first. Returns the slot ids, or null.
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
      const chosen = [lecture, tutorial, labs[0]].filter((g) => g && g.meetings.length);
      return chosen.flatMap((g) => g.meetings.map((m) => String(m.slotId)));
    }
  }
  return null;
}

// Builds the student's Winter draft through the advising services: the mandatory courses due this
// term first (req 63), then their semester's courses while the hours allow (req 71), each with its
// slots (req 76). leaveUnassigned: the last course keeps no slots (an incomplete draft, req 79).
async function buildDraft(student, advisor, winter, { leaveUnassigned = false, maxCourses = 8 } = {}) {
  const user = asUser(advisor);
  const termId = String(winter._id);
  const sid = student.studentId;
  if (!(await Schedule.exists({ student: student._id, termId: winter._id }))) {
    await openDraftSchedule(String(student._id), termId, user);
  }

  // Mandatory courses offered this term (req 63), with the offering for the student's major
  const selection = await getMandatorySelection(user, sid, termId);
  const due = selection.mandatoryCourses.filter((c) => !c.inDraft && c.offerings.length);
  const forMajor = (offerings) => offerings.find((o) => (o.eligibleGroups ?? []).some((g) => g.major === student.major)) ?? offerings[0];
  if (due.length) {
    await selectMandatoryCourses(user, sid, {
      termId, courses: due.map((c) => ({ courseCode: c.courseCode, offeringId: String(forMajor(c.offerings).offeringId) })),
    });
  }

  // Other eligible courses (req 70), "this semester" ones first, then the later and any-semester
  // ones in Team 3's order (a student in an even semester has no Winter course of their own
  // semester), while the hours allow
  const eligible = await getEligibleCourses(user, sid, termId);
  const RANK = { current: 0, future: 1, noFixedSemester: 2 };
  const ranked = eligible.courses
    .filter((c) => c.progression in RANK)
    .map((c, i) => ({ ...c, i }))
    .sort((a, b) => RANK[a.progression] - RANK[b.progression] || a.i - b.i);
  for (const course of ranked) {
    if (course.courseCode === 'BACH 800') continue; // added only through the bachelor project (req 60)
    const draft = await getDraft(String(student._id), termId, user);
    if (draft.schedule.courses.length >= maxCourses) break;
    if (draft.schedule.courses.some((c) => c.courseCode === course.courseCode)) continue;
    if (draft.hours.limit != null && course.creditHours > draft.hours.remaining) continue;
    const offering = forMajor(course.offerings);
    if (!offering) continue;
    await addCourse(String(student._id), termId, String(offering.offeringId), user).catch(() => null);
  }

  // Slots for every course, in the student's tutorial group number where it fits
  const draft = await getDraft(String(student._id), termId, user);
  const preferred = (Number(sid.replace(/\D/g, '')) % 3) + 1;
  const courses = draft.schedule.courses.filter((c) => !c.slots?.length);
  const assigned = [];
  for (const [i, c] of courses.entries()) {
    if (leaveUnassigned && i === courses.length - 1) break;
    const catalogue = await Course.findOne({ code: c.courseCode }).lean();
    const options = await getCourseSlots(user, sid, { termId, courseCode: c.courseCode });
    const slotIds = pickGroups(options, catalogue, preferred);
    if (!slotIds) continue;
    await assignCourseSlots(user, sid, { termId, courseCode: c.courseCode, slotIds });
    assigned.push(c.courseCode);
  }
  // A complete draft: a non-mandatory course whose slots fit nowhere comes out again (req 72)
  if (!leaveUnassigned) {
    for (const c of (await getDraft(String(student._id), termId, user)).schedule.courses) {
      if (!c.mandatory && !assigned.includes(c.courseCode) && !c.slots?.length) {
        await removeCourse(String(student._id), termId, String(c.courseId), user);
      }
    }
  }
  await saveDraft(String(student._id), termId, user);
  const final = await getDraft(String(student._id), termId, user);
  return { draft: final, assigned };
}

async function scheduleOf(student, term) {
  return Schedule.findOne({ student: student._id, termId: term._id }).lean();
}

// [studentId, advisor email, target status, reopen reason]
const WINTER_SCHEDULES = [
  ['58-1001', 'advisor@guc.edu.eg', 'Draft'],
  ['58-3110', 'advisor@guc.edu.eg', 'Complete'], // Ola Sameh: every course has its slots, not marked ready yet
  ['58-1003', 'advisor@guc.edu.eg', 'Ready for Student Review'],
  ['61-2258', 'hossam.fawzy@guc.edu.eg', 'Ready for Student Review'],
  ['61-0874', 'sara.mahmoud@guc.edu.eg', 'Ready for Student Review'],
  ['58-1002', 'advisor2@guc.edu.eg', 'Ready for Student Review'],
  ['52-1190', 'sara.mahmoud@guc.edu.eg', 'Processed'],
  ['55-3307', 'hossam.fawzy@guc.edu.eg', 'Reopened', 'DMET 501 moved to a new lecture time; the student needs a different tutorial group.'],
];

async function winterSchedules(winter) {
  const lines = [];
  for (const [studentId, email, target, reason] of WINTER_SCHEDULES) {
    const [student, advisor] = await Promise.all([byStudentId(studentId), byEmail(email)]);
    if (!student || !advisor) {
      lines.push(`${studentId}: student or ${email} missing`);
      continue;
    }
    if (await scheduleOf(student, winter)) {
      continue; // already built: left as it is
    }
    const staff = asUser(advisor);
    const { draft, assigned } = await buildDraft(student, advisor, winter, { leaveUnassigned: target === 'Draft', maxCourses: target === 'Draft' ? 4 : 8 });
    let status = draft.schedule.status;
    if (target !== 'Draft' && target !== 'Complete') {
      const readiness = await getReadiness(String(student._id), String(winter._id), staff);
      if (readiness.blocking.length) {
        lines.push(`${studentId} left a Draft: ${readiness.blocking.map((b) => b.message).join('; ')}`);
        continue;
      }
      await markReady(String(student._id), String(winter._id), staff);
      status = 'Ready for Student Review';
      const schedule = await scheduleOf(student, winter);
      if (target === 'Processed' || target === 'Reopened') {
        await processSchedule(String(schedule._id), staff);
        status = 'Processed';
      }
      if (target === 'Reopened') {
        await reopenSchedule(String(schedule._id), reason, staff);
        status = 'Reopened (Draft)';
      }
    }
    lines.push(`${studentId} ${student.fullName}: ${status}, ${draft.schedule.courses.length} courses (${assigned.length} with slots), ` +
      `${draft.hours.selected}/${draft.hours.limit} h, by ${advisor.fullName}`);
  }
  return lines.length ? lines : 'already built';
}

// --- Slot changes (reqs 40-48) ---------------------------------------------------------------------

// The student's slots of one type in their Winter schedule
async function slotsOfType(student, winter, type) {
  const schedule = await scheduleOf(student, winter);
  if (!schedule) return [];
  const rows = await ScheduleSlot.find({ scheduleId: schedule._id }).lean();
  return Slot.find({ _id: { $in: rows.map((r) => r.slotId) }, type }).populate('course', 'code').sort({ day: 1 }).lean();
}

async function slotChanges(winter) {
  if (await SlotChangeRequest.exists({ termId: winter._id })) return 'already made';
  const lines = [];
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });

  // Ahmed Tarek (Sara Mahmoud): one withdrawn, one pending
  const ahmed = await byStudentId('61-0874');
  const [a1, a2] = await slotsOfType(ahmed, winter, 'Tutorial');
  if (a1 && a2) {
    const first = await requestSlotChange(asUser(ahmed), { slotId: String(a1._id), preferenceNote: 'Any tutorial on Sunday, please.' });
    await withdrawSlotChange(asUser(ahmed), idOf(first));
    await backdate(SlotChangeRequest, idOf(first), 6);
    const second = await requestSlotChange(asUser(ahmed), { slotId: String(a2._id), preferenceNote: 'This tutorial clashes with my part-time job; an earlier one would be better.' });
    await backdate(SlotChangeRequest, idOf(second), 2);
    lines.push(`61-0874 Ahmed Tarek: ${a1.course.code} withdrawn, ${a2.course.code} pending`);
  }

  // Nour Adel (Advisor 2): one approved (moved to the first usable alternative), one rejected
  const nour = await byStudentId('58-1002');
  const advisor2 = await byEmail('advisor2@guc.edu.eg');
  const [n1, n2] = await slotsOfType(nour, winter, 'Tutorial');
  if (n1 && n2) {
    const approved = await requestSlotChange(asUser(nour), { slotId: String(n1._id), preferenceNote: 'A morning tutorial would let me attend my lab on time.' });
    const { alternatives } = await getSlotChangeAlternatives(asUser(advisor2), idOf(approved));
    const usable = alternatives.find((a) => a.usable);
    if (usable) {
      await decideSlotChange(asUser(advisor2), idOf(approved), { decision: 'Approved', approvedSlotId: String(usable.slotId), responseNote: 'Moved you to a group with free seats.' });
    }
    await backdate(SlotChangeRequest, idOf(approved), 9);
    const rejected = await requestSlotChange(asUser(nour), { slotId: String(n2._id), preferenceNote: 'Could I move to Tutorial 1?' });
    await decideSlotChange(asUser(coordinator), idOf(rejected), { decision: 'Rejected', responseNote: 'Tutorial 1 is full; your current group keeps your week free on Thursday.' });
    await backdate(SlotChangeRequest, idOf(rejected), 4);
    lines.push(`58-1002 Nour Adel: ${n1.course.code} ${usable ? 'approved' : 'pending (no usable alternative)'}, ${n2.course.code} rejected`);
  }

  // Youssef Samir (Test Advisor): one pending lab or tutorial change, for the Test Advisor to decide
  const youssef = await byStudentId('58-1003');
  const [y1] = [...await slotsOfType(youssef, winter, 'Lab'), ...await slotsOfType(youssef, winter, 'Tutorial')];
  if (y1) {
    const request = await requestSlotChange(asUser(youssef), { slotId: String(y1._id), preferenceNote: '' });
    await backdate(SlotChangeRequest, idOf(request), 1);
    lines.push(`58-1003 Youssef Samir: ${y1.course.code} ${y1.type} ${y1.groupNumber} pending`);
  }
  return lines;
}

// --- Swaps in Spring (reqs 34-39) ------------------------------------------------------------------

async function swaps(spring) {
  if (await SwapRequest.exists({ termId: spring._id })) return 'already made';
  const [hassan, mazen, omar, salma] = await Promise.all(['58-2215', '58-4103', '58-4101', '58-4102'].map(byStudentId));
  const groupOf = async (student) => (await Schedule.findOne({ student: student._id, termId: spring._id }).lean())?.tutorialGroupId;
  if (!hassan || !(await groupOf(hassan))) throw new Error('the CSEN 3 Spring groups are missing: run seed/spring-term.seed.js first');
  const lecture = await LectureGroup.findOne({ termId: spring._id, major: 'CSEN', semester: 3 }).lean();
  const groups = await TutorialGroup.find({ lectureGroupId: lecture._id }).sort({ tutorialNum: 1 }).lean();
  const [t1, t2, t3] = groups.map((g) => String(g._id));

  // Completed: Mazen (T1) asks for T3, Salma (T3) takes it: Mazen -> T3, Salma -> T1
  const done = await submitSwapRequest(asUser(mazen), { desiredGroupIds: [t3] });
  await completeSwapRequest(asUser(salma), idOf(done), { confirm: true });
  await backdate(SwapRequest, idOf(done), 5);
  // Withdrawn: Salma (now T1) asked for T2, then changed her mind
  const withdrawn = await submitSwapRequest(asUser(salma), { desiredGroupIds: [t2] });
  await withdrawSwapRequest(asUser(salma), idOf(withdrawn));
  await backdate(SwapRequest, idOf(withdrawn), 3);
  // Open: Omar Nabil (T2) asks for T1 or T3; Hassan Ali (T1) can complete it in the app
  const open = await submitSwapRequest(asUser(omar), { desiredGroupIds: [t1, t3] });
  await backdate(SwapRequest, idOf(open), 1);
  // Open: Mazen Adel (now T3) asks for T2; Omar Nabil (T2) can complete it, or Mazen withdraws it
  await submitSwapRequest(asUser(mazen), { desiredGroupIds: [t2] });
  return [
    'Mazen Adel T1 -> T3 completed by Salma Fathy (now T1)',
    'Salma Fathy: request for T2 withdrawn',
    `Omar Nabil (T2): open request for T1 or T3 (Hassan Ali, T1, can complete it)`,
    'Mazen Adel (T3): open request for T2',
  ];
}

// --- Extra hours and payments (reqs 83-102) --------------------------------------------------------

// One Spring course of the student's major they have not taken (the term's published offerings only)
async function springCourse(student, spring, skip = []) {
  const record = await AcademicRecord.findOne({ student: student._id }).lean();
  const taken = new Set((record?.entries ?? []).map((e) => e.courseCode));
  const offered = await CourseOffering.distinct('course', { term: spring._id, status: 'published' });
  const courses = await Course.find({ _id: { $in: offered }, deletedAt: null, courseType: { $ne: 'huma' }, 'recommendedFor.major': student.major })
    .sort({ code: 1 }).lean();
  const course = courses.find((c) => !taken.has(c.code) && !skip.includes(c.code) && c.code !== 'BACH 800' && c.creditHours <= 4);
  if (!course) throw new Error(`no Spring course left for ${student.studentId}`);
  return course;
}

// [studentId, what happens after the request]
const EXTRA_HOURS = [
  ['52-3001', 'approved'], // Nadia Fares: waiting for her payment choice (req 90-92 in the app)
  ['52-3002', 'card-failed'], // Kareem Lotfy: approved, a card payment declined (req 93 retries it)
  ['52-3003', 'wallet'], // Rana Sobhy: paid from her wallet (receipt, req 94; refund in the app, req 102)
  ['52-3004', 'deferred'], // Adham Nabil: added to the next installment (confirmation; cancel in the app)
  ['52-3005', 'card-refunded'], // Hana Zaki: paid by card, then refunded (every phase in the history)
  ['52-3006', 'deferred-cancelled'], // Tarek Fouad: deferred, then the deferred charge cancelled
  ['52-0961', 'rejected'], // Mohamed Ashraf
  ['52-1190', 'withdrawn'], // Salma Hany
  ['52-3021', 'pending'], // Mai Hesham (Lilian Eskaros's is the other pending one, requests.seed.js)
  ['52-3020', 'approved'], // Youssef Wael: waiting for his payment choice; his wallet is too low to pay it
  ['52-3007', 'pending'], // Sherif Hamdy
  ['52-3008', 'pending'], // Dina Mourad
];

async function extraHours(spring) {
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  const staff = asUser(coordinator);
  const lines = [];
  for (const [studentId, outcome] of EXTRA_HOURS) {
    const student = await User.findOne({ studentId }).populate('advisorId');
    if (!student?.advisorId) {
      lines.push(`${studentId}: student or advisor missing`);
      continue;
    }
    if (await ExtraHoursRequest.exists({ student: student._id })) continue;
    const advisor = asUser(student.advisorId);
    const course = await springCourse(student, spring);
    const request = await createExtraHours(advisor, {
      studentId, termId: String(spring._id), courses: [String(course._id)], requestedHours: course.creditHours,
    });
    const id = idOf(request);
    await backdate(ExtraHoursRequest, id, 12 - lines.length);
    const decide = (decision, note) => decideExtraHours(staff, id, { decision, note });
    let note = 'Pending';
    if (outcome === 'withdrawn') {
      await withdrawExtraHours(advisor, id);
      note = 'Withdrawn by the advisor';
    } else if (outcome === 'rejected') {
      await decide('Rejected', 'Rejected: finish the failed course first, then request again.');
      note = 'Rejected';
    } else if (outcome !== 'pending') {
      await decide('Approved', 'Approved: the student graduates this year and stays within 34 hours.');
      const record = await createFinancialRecordForApprovedRequest(id);
      const recordId = idOf(record);
      const user = asUser(student);
      note = 'Approved, waiting for the payment choice';
      if (outcome === 'wallet') {
        await payWithWallet(recordId, user);
        note = 'paid from the wallet';
      } else if (outcome === 'deferred' || outcome === 'deferred-cancelled') {
        await deferToNextInstallment(recordId, user);
        note = 'added to the next installment';
        if (outcome === 'deferred-cancelled') {
          await cancelDeferredCharge(recordId, 'The student dropped the course before the installment was billed.', staff);
          note += ', then the deferred charge cancelled';
        }
      } else if (outcome === 'card-failed' || outcome === 'card-refunded') {
        const { checkout } = await createCheckout(user, { purpose: 'extra_hours', financialRecordId: recordId });
        note = `card payment ${await payByCard(user, checkout, { declined: outcome === 'card-failed' })}`;
        if (outcome === 'card-refunded') {
          await refundPayment(recordId, 'The course was cancelled by the faculty.', staff);
          note += ', then refunded to the wallet';
        }
      }
    }
    const daysAgo = 12 - lines.length;
    await FinancialRecord.collection.updateMany({ extraHoursRequest: new mongoose.Types.ObjectId(id) }, { $set: { createdAt: new Date(Date.now() - daysAgo * DAY) } });
    lines.push(`${studentId} ${student.fullName}: ${course.code} (${course.creditHours} h) ${note}`);
  }
  return lines.length ? lines : 'already made';
}

// --- Exit exams (reqs 108-109, 115) -----------------------------------------------------------------

async function exitExams() {
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  const lines = [];
  const cases = [
    ['52-0961', 'CSEN 702', null], // Mohamed Ashraf: pending
    ['52-3009', 'CSEN 703', null], // Nada Fawzy: pending
    ['52-3007', 'CSEN 704', 'Rejected: CSEN 704 is offered again in Winter 2027/2028; place it in the graduation plan.'], // Sherif Hamdy
  ];
  for (const [studentId, code, rejectNote] of cases) {
    const student = await User.findOne({ studentId }).populate('advisorId');
    if (!student || await ExitExamRequest.exists({ student: student._id })) continue;
    const course = await Course.findOne({ code }).lean();
    const request = await createExitExam(asUser(student.advisorId), {
      studentId, courseId: String(course._id), reason: 'not_offered',
      explanation: `${code} is only offered in Winter, and the student's last semester is a Spring term.`,
    });
    let status = 'Pending';
    if (rejectNote) {
      await decideExitExam(asUser(coordinator), idOf(request), { decision: 'Rejected', note: rejectNote });
      status = 'Rejected';
    }
    await backdate(ExitExamRequest, idOf(request), 3 + lines.length * 4);
    lines.push(`${studentId} ${student.fullName}: ${code} ${status}`);
  }
  return lines.length ? lines : 'already made';
}

// --- More pending requests, a previous term, full slots, another swap group ----------------------------

// Two more pending removal requests, so approving and rejecting can both be shown
async function pendingRemovals() {
  const lines = [];
  for (const [studentId, courseCode, details] of [
    ['52-3008', 'CSEN 701', 'Dina has completed more than 157 hours; CSEN 701 can be deferred so she graduates on time.'],
    ['52-3007', 'CSEN 704', 'Sherif has completed more than 157 hours and asks to defer CSEN 704.'],
  ]) {
    const student = await User.findOne({ studentId }).populate('advisorId');
    if (!student?.advisorId || await MandatoryRemovalRequest.exists({ student: student._id, courseCode })) continue;
    const request = await createRemovalRequest(asUser(student.advisorId), { studentId, courseCode, reason: 'over_157_hours', details });
    await backdate(MandatoryRemovalRequest, idOf(request), 2 + lines.length * 3);
    lines.push(`${studentId} ${student.fullName}: ${courseCode} pending`);
  }
  return lines.length ? lines : 'already made';
}

// A previous term that has ended, with offerings: Spring 2025/2026, a copy of this Spring's plan
// (req 23 shows it; req 24 can copy from it). Made through the Administrator's copy (req 24) then published.
async function previousTerm(spring) {
  let term = await AcademicTerm.findOne({ academicYear: '2025/2026', season: 'Spring' });
  if (term && await CourseOffering.exists({ term: term._id })) return 'Spring 2025/2026 exists with its offerings';
  if (!term) {
    term = await createTerm({
      academicYear: '2025/2026', season: 'Spring',
      startDate: '2026-02-07', endDate: '2026-06-20', teachingStartDate: '2026-02-14', teachingEndDate: '2026-05-30',
      registrationStartDate: '2026-01-11', registrationEndDate: '2026-02-05',
      advisingDeadline: '2026-02-01T21:59:59Z', swapDeadline: '2026-02-21T21:59:59Z',
    });
  }
  // Copy a handful of this Spring's offerings back into it, with their slots and instructors
  const admin = await User.findOne({ role: 'administrator' });
  const bach = await Course.findOne({ code: 'BACH 800' }).select('_id').lean();
  const sample = await CourseOffering.find({ term: spring._id, status: 'published', course: { $ne: bach?._id } }).populate('course', 'code').limit(8).lean();
  if (!sample.length) throw new Error('Spring 2026/2027 has no offerings to copy: run seed/spring-term.seed.js first');
  for (const offering of sample) {
    const copy = await CourseOffering.create({
      course: offering.course._id, term: term._id, eligibleGroups: offering.eligibleGroups, groupKeys: offering.groupKeys,
      status: 'published', publishedAt: new Date('2026-01-20T08:00:00Z'), publishedBy: admin._id, createdBy: admin._id,
    });
    const slots = await Slot.find({ offering: offering._id }).lean();
    await Slot.insertMany(slots.map(({ _id, offering: _o, term: _t, assignedCount: _a, createdAt: _c, updatedAt: _u, __v, ...slot }) => ({
      ...slot, offering: copy._id, term: term._id,
    })));
  }
  return `Spring 2025/2026 (ended) with ${sample.length} published offerings: ${sample.map((o) => o.course.code).join(', ')}`;
}

// Full slots: the third tutorial of a few Winter courses keeps only the seats already taken, so the
// slot pickers and the slot-change comparison show a full slot
async function fullSlots(winter) {
  const courses = await Course.find({ code: { $in: ['CSEN 501', 'CSEN 503', 'ELCT 301', 'MATH 301', 'CSEN 301'] } }).select('_id code').lean();
  const slots = await Slot.find({ term: winter._id, type: 'Tutorial', groupNumber: 3, course: { $in: courses.map((c) => c._id) }, assignedCount: { $gte: 1 } }).lean();
  const filling = slots.filter((s) => s.maxCapacity !== s.assignedCount);
  for (const slot of filling) await Slot.updateOne({ _id: slot._id }, { $set: { maxCapacity: slot.assignedCount } });
  const name = (s) => `${courses.find((c) => String(c._id) === String(s.course))?.code} Tutorial 3 ${s.day} ${s.startTime}`;
  return filling.length ? `now full: ${filling.map(name).join(', ')}` : `already full: ${slots.map(name).join(', ') || 'none'}`;
}

// Farah Nabil in a DMET 3 Spring group: her groups have other courses than Hassan Ali's (CSEN 3),
// so neither is a swap destination for the other
async function otherSwapGroup(spring) {
  const farah = await byStudentId('58-2290');
  if (!farah || await Schedule.exists({ student: farah._id, termId: spring._id })) return 'already in a group';
  const lecture = await LectureGroup.findOne({ termId: spring._id, major: 'DMET', semester: 3 }).lean();
  if (!lecture) throw new Error('the DMET 3 Spring groups are missing: run seed/spring-term.seed.js first');
  const t1 = await TutorialGroup.findOne({ lectureGroupId: lecture._id, tutorialNum: 1 }).lean();
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  await assignStudents({ termId: String(spring._id), tutorialGroupId: String(t1._id), studentIds: [String(farah._id)] }, String(coordinator._id));
  return 'Farah Nabil assigned to Spring DMET 3 L1/T1';
}

// --- Graduation plans (reqs 103-114) -----------------------------------------------------------------

// Every remaining core / humanities course (except one with an approved exit exam), each in the first
// plan term it fits: offered in that season, after its remaining prerequisites, within the term's hours
async function placeRemaining(advisor, studentId, skipCode) {
  const planning = await getPlanningOptions(asUser(advisor), studentId);
  const seasonOf = (season) => (season.startsWith('Summer') ? 'Summer' : season);
  const used = new Map();
  const termOf = new Map();
  const left = planning.remainingCourses.filter((c) => c.courseType !== 'elective' && c.courseCode !== skipCode);
  const remaining = new Set(left.map((c) => c.courseCode));
  const assignments = [];
  for (let progress = true; progress;) {
    progress = false;
    for (const course of left.filter((c) => !termOf.has(c.courseCode))) {
      const after = Math.max(-1, ...course.prerequisites.filter((p) => remaining.has(p.courseCode)).map((p) => termOf.get(p.courseCode) ?? Infinity));
      if (after === Infinity) continue;
      const index = planning.terms.findIndex((term, i) => {
        if (i <= after || !course.offeringSeasons.includes(seasonOf(term.season))) return false;
        const limit = planning.hourLimits.find((l) => l.places.includes(term.name));
        return !limit || (used.get(limit.name) ?? 0) + course.creditHours <= limit.maxHours;
      });
      if (index < 0) continue;
      const term = planning.terms[index];
      const limit = planning.hourLimits.find((l) => l.places.includes(term.name));
      if (limit) used.set(limit.name, (used.get(limit.name) ?? 0) + course.creditHours);
      termOf.set(course.courseCode, index);
      assignments.push({ courseCode: course.courseCode, academicYear: term.academicYear, season: term.season });
      progress = true;
    }
  }
  const unplaced = left.filter((c) => !termOf.has(c.courseCode)).map((c) => c.courseCode);
  if (unplaced.length) throw new Error(`${studentId}: could not place ${unplaced.join(', ')}`);
  return assignments;
}

// [studentId, final status, coordinator note, course left out (approved exit exam)]
const PLANS = [
  ['52-3020', 'Accepted', 'Accepted: every remaining course is placed by semester 10.'], // Youssef Wael
  ['52-3021', 'Rejected', 'Rejected: take CSEN 1003 with CSEN 1001 in Spring so the load stays balanced, then resubmit.'], // Mai Hesham
  ['52-3022', 'Draft'], // Ali Samir: the advisor's private draft
  ['52-2102', 'Submitted', null, 'CSEN 703'], // Mariam Fouad: waits for the coordinator's decision
];

async function graduationPlans() {
  const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
  const lines = [];
  for (const [studentId, status, note, skipCode] of PLANS) {
    const student = await User.findOne({ studentId }).populate('advisorId');
    if (!student?.advisorId || await GraduationPlan.exists({ student: student._id })) continue;
    const advisor = student.advisorId;
    try {
      const assignments = await placeRemaining(advisor, studentId, skipCode);
      const plan = await createPlan(asUser(advisor), { studentId, assignments, extraSemesters: 0 });
      if (status !== 'Draft') await submitPlan(asUser(advisor), idOf(plan));
      if (status === 'Accepted' || status === 'Rejected') {
        await decidePlan(asUser(coordinator), idOf(plan), { decision: status, responseNote: note });
      }
      await backdate(GraduationPlan, idOf(plan), 2 + lines.length * 5);
      lines.push(`${studentId} ${student.fullName}: ${assignments.length} courses placed, ${status}`);
    } catch (err) {
      problems.push(`graduation plan of ${studentId}: ${err.message}`);
      lines.push(`${studentId} ${student.fullName}: PROBLEM ${err.message}`);
    }
  }
  return lines.length ? lines : 'already made';
}

// --- Probation warnings (req 118) --------------------------------------------------------------------

const JENNIE = '58-1180';

async function dueStudents() {
  const students = await User.find({ role: 'student', studentType: 'advising', isActive: true }).select('studentId fullName gucEmail').lean();
  const [records, warnings] = await Promise.all([
    AcademicRecord.find({ student: { $in: students.map((s) => s._id) } }).select('student entries').lean(),
    ProbationWarning.find({ student: { $in: students.map((s) => s._id) } }).select('student streakStart').lean(),
  ]);
  const entriesOf = new Map(records.map((r) => [String(r.student), r.entries]));
  return students
    .map((s) => ({
      ...s,
      due: warningDue(semesterStandings(entriesOf.get(String(s._id)) ?? []),
        warnings.filter((w) => String(w.student) === String(s._id)).map((w) => w.streakStart)),
    }))
    .filter((s) => s.due);
}

// The seeded probation students (Omar Hassan, Mariam Khaled, Karim Mostafa) were warned about their
// current streak on 1 October: recorded here, so the list of sent warnings has entries and the next
// check emails only Jennie Ayoub
async function probationHistory() {
  const lines = [];
  for (const s of await dueStudents()) {
    if (s.studentId === JENNIE) continue;
    const warning = await ProbationWarning.create({
      student: s._id, studentId: s.studentId, sentTo: s.gucEmail, streakStart: s.due.streakStart,
      semesters: s.due.semesters, gpa: s.due.gpa, emailId: 'sent-before-the-evaluation',
    });
    await ProbationWarning.collection.updateOne({ _id: warning._id }, { $set: { createdAt: new Date('2026-10-01T07:00:00Z') } });
    lines.push(`${s.studentId} ${s.fullName}: warned on 1 Oct 2026 (${s.due.semesters.join(', ')})`);
  }
  return lines.length ? lines : 'nothing to record';
}

// --- Run ---------------------------------------------------------------------------------------------

async function seed() {
  await connectDB();
  if (ARGS.includes('--remove-reminder-term')) {
    await step('remove the reminder test term', removeReminderTerm);
    return;
  }
  const [winter, spring] = await Promise.all([
    AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Winter' }),
    AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' }),
  ]);
  if (!winter || !spring) throw new Error('Winter and Spring 2026/2027 are missing: run the earlier seeds first (npm run seed:all)');

  await step('Winter 2026/2027 (reqs 16-17, 57)', () => openWinterAdvising(winter));
  await step('copy target term (req 24)', copyTargetTerm);
  await step('reminder test term (req 121)', reminderTerm);
  await step('wallet history (req 89)', walletHistory);
  await step('preferences (reqs 57-58)', () => preferences(winter));
  await step('Winter schedules (reqs 62-82)', () => winterSchedules(winter));
  await step('slot changes (reqs 40-48)', () => slotChanges(winter));
  await step('swaps (reqs 34-39)', () => swaps(spring));
  await step('extra hours and payments (reqs 83-102)', () => extraHours(spring));
  await step('exit exams (reqs 108-109)', exitExams);
  await step('more pending removals (reqs 64-69)', pendingRemovals);
  await step('previous term with offerings (Spring 2025/2026)', () => previousTerm(spring));
  await step('full slots (reqs 47, 75)', () => fullSlots(winter));
  await step('a non-matching swap group (reqs 34-35)', () => otherSwapGroup(spring));
  await step('graduation plans (reqs 103-114)', graduationPlans);
  await step('probation warning history (req 118)', probationHistory);

  // Read-only: who the next probation check would email (must be only Jennie Ayoub)
  const due = await dueStudents();
  console.log(`\nDue for a probation warning: ${due.map((s) => `${s.studentId} ${s.fullName}`).join(', ') || 'nobody'}`);
  const others = due.filter((s) => s.studentId !== JENNIE);
  if (others.length) console.log(`WARNING: the next check would also email ${others.map((s) => s.studentId).join(', ')}; their data is not changed`);

  printHowToTest();
  if (problems.length) {
    console.log(`\n${problems.length} step(s) had a problem:\n  ${problems.join('\n  ')}`);
    process.exitCode = 1;
  }
}

// "How to test in the UI": each requirement, the account to log in with and where to click
function printHowToTest() {
  console.log('\n=== How to test in the UI (every password: Password1234!) ===');
  let team = null;
  for (const row of CHECKLIST) {
    if (row.team !== team) {
      team = row.team;
      console.log(`\n${team}`);
    }
    console.log(`  ${String(row.step).padEnd(6)} ${row.account.padEnd(32)} ${row.where}`);
  }
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
