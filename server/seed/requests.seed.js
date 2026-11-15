// Seed: the request data no other seed creates, so every Sprint 2 list has something to show:
//   - extra-hours requests (reqs 83-87, 95): one Pending, one Approved, one Rejected
//   - a slot-change request from an advising student (reqs 40-48)
//   - an open swap request from a normal student (reqs 35-39)
//   - scheduling preferences of two advising students (reqs 57-58)
// The requests go through the modules' own services, as the logged-in person would do it, so they
// pass the same checks as the app. The preferences are saved through Team 5's model instead: the
// service only accepts them before the running term's advising deadline, which has passed, and
// the Advisor's view (req 58) needs some to show. Only ADDS data; a step that is already done, or whose
// prerequisites are missing, is skipped with its reason.
// Run after: seed:evaluation, teams34.seed.js, team4.sprint2.seed.js (npm run seed:all does all).
// Run from server/:  node seed/requests.seed.js
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import { createRequest, decideRequest } from '../src/modules/extra-hours/extra-hours.service.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import { requestSlotChange } from '../src/modules/slot-changes/slot-changes.service.js';
import { submitSwapRequest } from '../src/modules/swaps/swaps.service.js';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';
import { SECTION_KEYS } from '../src/modules/schedule-preferences/schedule-preferences.rules.js';

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role });
const byEmail = (gucEmail) => User.findOne({ gucEmail });

async function step(label, action) {
  try {
    console.log(`done     ${label}: ${await action()}`);
  } catch (err) {
    console.log(`skipped  ${label}: ${err.message}`);
  }
}

// The first courses of the student's programme they have not passed, up to maxHours in total
async function coursesToRequest(student, maxHours) {
  const record = await AcademicRecord.findOne({ student: student._id }).lean();
  const attempted = new Set((record?.entries ?? []).map((e) => e.courseCode));
  const courses = await Course.find({ deletedAt: null, 'recommendedFor.major': student.major }).sort({ creditHours: 1, code: 1 }).lean();
  const picked = [];
  let hours = 0;
  for (const course of courses) {
    if (attempted.has(course.code) || hours + course.creditHours > maxHours) continue;
    picked.push(course);
    hours += course.creditHours;
    if (picked.length === 2) break;
  }
  if (!picked.length) throw new Error(`no course of at most ${maxHours} hours left to take`);
  return { ids: picked.map((c) => String(c._id)), hours, codes: picked.map((c) => c.code).join(', ') };
}

// studentId: university ID; maxHours: what the eligibility rules allow this student
async function extraHours(studentId, term, maxHours, decision) {
  const student = await User.findOne({ studentId }).populate('advisorId');
  if (!student?.advisorId) throw new Error(`${studentId} or their advisor not found`);
  if (await ExtraHoursRequest.exists({ student: student._id })) throw new Error(`${studentId} already has an extra-hours request`);
  const { ids, hours, codes } = await coursesToRequest(student, maxHours);
  const request = await createRequest(asUser(student.advisorId), { studentId, termId: String(term._id), courses: ids, requestedHours: hours });
  if (decision) {
    const coordinator = await User.findOne({ role: 'coordinator', isActive: true });
    await decideRequest(asUser(coordinator), String(request.id), decision);
  }
  return `${studentId} ${hours} h (${codes}) ${decision?.decision ?? 'Pending'}`;
}

function preferences(days, note) {
  const sections = Object.fromEntries(SECTION_KEYS.map((key) => [key, []]));
  sections.preferredDays = days.map((day, i) => ({ day, priority: i + 1 }));
  sections.daysOff = [{ day: 'Thursday', priority: 1 }];
  sections.avoidedTimes = [{ fromSlot: 5, toSlot: 5, priority: 1 }];
  return { sections, note };
}

async function seed() {
  await connectDB();
  const spring = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' });
  const terms = await AcademicTerm.find().sort({ startDate: 1 });
  if (!spring) throw new Error('Spring 2026/2027 is missing: run npm run seed:evaluation first');

  // --- Extra hours (Team 2). Semester 5 may add 3 hours; a student graduating within a year up to 34 in total
  await step('extra hours, pending', () => extraHours('58-3012', spring, 3));
  await step('extra hours, approved', () =>
    extraHours('52-1190', spring, 8, { decision: 'Approved', note: 'Approved: the student graduates this year and the total stays within 34 hours.' }));
  await step('extra hours, rejected', () =>
    extraHours('52-0961', spring, 8, { decision: 'Rejected', note: 'Rejected: finish the failed course first, then request again.' }));

  // --- Slot change (Teams 3 and 4): the advising student whose schedule is Ready for Student Review
  await step('slot-change request', async () => {
    const student = await byEmail('team34.advising@student.guc.edu.eg');
    if (!student) throw new Error('team34.advising is missing: run seed/teams34.seed.js and seed/team4.sprint2.seed.js first');
    const schedule = await Schedule.findOne({ student: student._id, status: 'Ready for Student Review' });
    if (!schedule) throw new Error('team34.advising has no schedule that is Ready for Student Review');
    const row = await ScheduleSlot.findOne({ scheduleId: schedule._id });
    if (!row) throw new Error('that schedule has no slots');
    await requestSlotChange(asUser(student), { slotId: String(row.slotId), preferenceNote: 'I would prefer a morning group if one has seats.' });
    return 'team34.advising asked to change one slot';
  });

  // --- Swap (Team 4): normal1 asks to move into normal2's tutorial group
  await step('swap request', async () => {
    const [one, two] = await Promise.all([byEmail('team34.normal1@student.guc.edu.eg'), byEmail('team34.normal2@student.guc.edu.eg')]);
    if (!one || !two) throw new Error('team34.normal1/2 are missing: run seed/teams34.seed.js first');
    const theirs = await Schedule.findOne({ student: two._id, tutorialGroupId: { $ne: null } }).sort({ createdAt: -1 });
    if (!theirs) throw new Error('team34.normal2 has no group: run seed/team4.sprint2.seed.js first');
    await submitSwapRequest(asUser(one), { desiredGroupIds: [String(theirs.tutorialGroupId)] });
    return 'team34.normal1 asked to swap into the group of team34.normal2';
  });

  // --- Preferences (Team 5), for the running term (or the first one when none is running)
  const now = new Date();
  const running = terms.find((t) => t.startDate <= now && t.endDate >= now) ?? terms[0];
  for (const [studentId, days, note] of [
    ['58-1003', ['Sunday', 'Tuesday'], 'I commute from 6th of October, so early slots are hard for me.'],
    ['58-3012', ['Monday', 'Wednesday'], 'I work on Saturdays.'],
  ]) {
    await step(`preferences of ${studentId}`, async () => {
      const student = await User.findOne({ studentId });
      if (!student) throw new Error('student not found');
      if (await SchedulePreference.exists({ student: student._id, term: running._id })) return 'already there';
      const { sections } = preferences(days, note);
      await SchedulePreference.create({ student: student._id, studentId, term: running._id, ...sections, note });
      return `saved for ${running.season} ${running.academicYear}`;
    });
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
