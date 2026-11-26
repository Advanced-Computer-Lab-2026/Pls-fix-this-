// Seed: Lilian Eskaros's pending extra-hours request (Spring 2026/2027, BACH 800), through the
// extra-hours service as her Advisor would send it. Every other request of the evaluation (extra
// hours in each status, slot changes, swaps, exit exams...) is made by evaluation-scenario.seed.js.
// Only ADDS data: when she already has a pending request it is skipped with its reason.
// Run from server/:  node seed/requests.seed.js   (npm run seed:all runs it)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import { createRequest } from '../src/modules/extra-hours/extra-hours.service.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role });

async function step(label, action) {
  try {
    console.log(`done     ${label}: ${await action()}`);
  } catch (err) {
    console.log(`skipped  ${label}: ${err.message}`);
  }
}

// The first courses of the student's programme they have not taken, up to maxHours in total.
// Only courses the term publishes: an extra-hours request may only name those (req 83).
async function coursesToRequest(student, term, maxHours) {
  const record = await AcademicRecord.findOne({ student: student._id }).lean();
  const attempted = new Set((record?.entries ?? []).map((e) => e.courseCode));
  const offered = await CourseOffering.distinct('course', { term: term._id, status: 'published' });
  const courses = await Course.find({ _id: { $in: offered }, deletedAt: null, 'recommendedFor.major': student.major })
    .sort({ creditHours: 1, code: 1 })
    .lean();
  const picked = [];
  let hours = 0;
  for (const course of courses) {
    if (attempted.has(course.code) || hours + course.creditHours > maxHours) continue;
    picked.push(course);
    hours += course.creditHours;
    if (picked.length === 2) break;
  }
  if (!picked.length) throw new Error(`no course of at most ${maxHours} hours left to take in ${term.season} ${term.academicYear}`);
  return { ids: picked.map((c) => String(c._id)), hours, codes: picked.map((c) => c.code).join(', ') };
}

// studentId: university ID; maxHours: what the eligibility rules allow this student
async function extraHours(studentId, term, maxHours) {
  const student = await User.findOne({ studentId }).populate('advisorId');
  if (!student?.advisorId) throw new Error(`${studentId} or their advisor not found`);
  if (await ExtraHoursRequest.exists({ student: student._id, decision: 'Pending' })) throw new Error(`${studentId} already has a pending extra-hours request`);
  const { ids, hours, codes } = await coursesToRequest(student, term, maxHours);
  const request = await createRequest(asUser(student.advisorId), { studentId, termId: String(term._id), courses: ids, requestedHours: hours });
  return `${studentId} ${hours} h (${codes}) Pending (${request.id})`;
}

async function seed() {
  await connectDB();
  const spring = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' });
  if (!spring) throw new Error('Spring 2026/2027 is missing: run npm run seed:evaluation first');

  // --- Extra hours (Team 2). Semester 5 may add 3 hours; a student graduating within a year up to 34 in total
  await step('extra hours, pending', () => extraHours('58-3012', spring, 3));
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
