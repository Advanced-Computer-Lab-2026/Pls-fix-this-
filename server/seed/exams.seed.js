// Seed: the Winter 2026/2027 exam schedules (midterms, finals, make-up finals), not yet published,
// with a few clashes to show the exam-clash feature.
//
// Every course offered in the term that students are registered in (not the bachelor project) gets a
// midterm, a final and a make-up final. The schedule is built so that it is clean:
//   - no major and semester has two exams on the same day;
//   - no registered student has two exams on the same day (midterms and finals);
//   - no registered student has two make-ups at the same time.
// Then four student clashes are planted, each an elective moved onto another course's time, so no
// major and semester ever has two exams at once (the system refuses that too):
//   Midterms  CSEN 905 onto CSEN 703: Test Advising Student and Mariam Khaled
//             RPW 401 onto CSEN 301: Youssef Gamal (advising) and the normal semester 3 students
//   Finals    CSEN 905 onto DMET 502: Test Advising Student and Mariam Khaled
//             DMET 905 onto DMET 904: Rana Sobhy and Salma Hany (last year: a warning on the make-up)
//
// Days: midterms from Sat 19 Dec 2026, finals from Sat 9 Jan 2027 (no Fridays), make-ups in the first
// week of Spring (6-11 Feb 2027). Slots: 09:00 and 13:00. Durations: midterm 2 h, final and make-up 3 h.
// CSEN 905 is a planted midterm clash and its seeded final starts at 13:00, so the clash plan
// demonstrates the alternate slot: 10:00-12:00 on the final day, leaving a one-hour break.
//
// Nothing is published: an administrator or coordinator checks the clash report, may swap exams, and
// publishes from the Exam schedule page. Publishing opens the clash cases and tells the students.
//
// Safe to run again: the term's exams, published periods and clash cases are removed and rebuilt.
// Run from server/ after seed:all:  node seed/exams.seed.js   (or npm run seed:exams)
// Add --dry-run to print the schedule's clashes without changing the database.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Exam from '../src/modules/exams/exams.model.js';
import ExamPeriod from '../src/modules/exams/exam-periods.model.js';
import ClashCase from '../src/modules/exams/clash-cases.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import User from '../src/modules/users/user.model.js';
import { findOfferings } from '../src/modules/courseOfferings/courseOfferings.service.js';
import { listTermRegistrations } from '../src/modules/schedules/schedules.service.js';
import { DEFAULT_DURATION, cohortClashes, studentClashes, endTime, alternateMidtermSlot } from '../src/modules/exams/exams.rules.js';

const TERM = { season: 'Winter', academicYear: '2026/2027' };
const SKIP = new Set(['BACH 800']); // the bachelor project has no exams
const SLOTS = ['09:00', '13:00'];
const DRY_RUN = process.argv.includes('--dry-run');

// GUC exam days: Saturday to Thursday
function examDays(from, count) {
  const days = [];
  for (let d = new Date(`${from}T00:00:00Z`); days.length < count; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 5) days.push(d.toISOString().slice(0, 10));
  }
  return days;
}
const DAYS = {
  midterm: examDays('2026-12-19', 12),
  final: examDays('2027-01-09', 12),
  makeup: examDays('2027-02-06', 6),
};

const PLANTED = {
  midterm: [['CSEN 905', 'CSEN 703'], ['RPW 401', 'CSEN 301']],
  final: [['CSEN 905', 'DMET 502'], ['DMET 905', 'DMET 904']],
};

const cohortsOf = (course) => (course.recommendedFor ?? []).filter((r) => r.semester != null).map((r) => `${r.major} ${r.semester}`);

// Places each course at the least busy day and slot where nothing collides. Midterms and finals:
// one exam a day for a cohort and for a student. Make-ups: no two at the same time for a student.
// A planted clash is placed as one unit with its partner course: the time they share must be free
// for the students of both, so the only clash it makes is the planted one.
function buildSchedule(kind, courses, studentsOf, planted = []) {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const linked = new Map(); // partner code -> the course moved onto its time
  for (const [moved, onto] of planted) {
    const [target, partner] = [byCode.get(moved), byCode.get(onto)];
    if (!target || !partner) {
      console.warn(`  ${kind}: ${moved} or ${onto} has no registered students; that clash is not planted`);
    } else if (cohortsOf(target).some((c) => cohortsOf(partner).includes(c))) {
      console.warn(`  ${kind}: ${moved} and ${onto} share a major and semester; that clash is not planted`);
    } else {
      linked.set(onto, target);
    }
  }
  const followers = new Set([...linked.values()].map((c) => c.code));
  const units = courses.filter((c) => !followers.has(c.code)).map((c) => [c, ...(linked.has(c.code) ? [linked.get(c.code)] : [])]);
  const weight = (unit) => unit.reduce((sum, c) => sum + studentsOf(c).size + cohortsOf(c).length * 10, 0);

  const placed = []; // { course, date, startTime }
  const load = new Map();
  // The units with the most constraints first
  units.sort((a, b) => weight(b) - weight(a) || a[0].code.localeCompare(b[0].code));
  for (const unit of units) {
    const cohorts = new Set(unit.flatMap(cohortsOf));
    const students = new Set(unit.flatMap((c) => [...studentsOf(c)]));
    const fits = (date, startTime) =>
      placed.every((p) => {
        const sameTime = p.date === date && (kind !== 'makeup' || p.startTime === startTime);
        if (!sameTime) return true;
        if (kind !== 'makeup' && cohortsOf(p.course).some((c) => cohorts.has(c))) return false;
        return ![...studentsOf(p.course)].some((s) => students.has(s));
      });
    let best = null;
    // Keep the alternate-midterm example deterministic in the seeded data. CSEN 905 is the moved
    // course in a planted midterm clash, so its final starts at 13:00 when there is a free day.
    const forcedStart = kind === 'final' && unit.some((c) => c.code === 'CSEN 905') ? '13:00' : null;
    for (const date of DAYS[kind]) {
      for (const startTime of forcedStart ? [forcedStart] : SLOTS) {
        if (!fits(date, startTime)) continue;
        const busy = load.get(`${date} ${startTime}`) ?? 0;
        if (!best || busy < best.busy) best = { date, startTime, busy };
      }
    }
    if (!best) throw new Error(`No free ${kind} day for ${unit.map((c) => c.code).join(' and ')}`);
    for (const course of unit) placed.push({ course, date: best.date, startTime: best.startTime });
    load.set(`${best.date} ${best.startTime}`, best.busy + unit.length);
  }
  return placed;
}

async function seedExams() {
  const term = await AcademicTerm.findOne(TERM);
  if (!term) throw new Error(`${TERM.season} ${TERM.academicYear} not found: run seed:all first`);
  const admin = await User.findOne({ role: 'administrator' }).select('_id');

  const offerings = await findOfferings({ termId: term._id });
  const courseIds = [...new Set(offerings.map((o) => String(o.courseId ?? o.course?._id ?? o.course)))];
  const registrations = await listTermRegistrations(term._id);
  const registered = new Set(registrations.flatMap((r) => r.courseIds));
  const courses = (await Course.find({ _id: { $in: courseIds } }).select('code recommendedFor').lean())
    .filter((c) => !SKIP.has(c.code) && registered.has(String(c._id)));
  const studentsByCourse = new Map(courses.map((c) => [String(c._id), new Set()]));
  for (const reg of registrations) for (const id of reg.courseIds) studentsByCourse.get(id)?.add(String(reg.student));
  const studentsOf = (course) => studentsByCourse.get(String(course._id)) ?? new Set();

  if (DRY_RUN) console.log('Dry run: nothing is written');
  const [removedExams, removedPeriods, removedCases] = DRY_RUN ? [{}, {}, {}] : await Promise.all([
    Exam.deleteMany({ term: term._id }),
    ExamPeriod.deleteMany({ term: term._id }),
    ClashCase.deleteMany({ term: term._id }),
  ]);
  if (!DRY_RUN) console.log(`Removed ${removedExams.deletedCount} exams, ${removedPeriods.deletedCount} published periods, ${removedCases.deletedCount} clash cases of ${TERM.season} ${TERM.academicYear}`);

  for (const kind of ['midterm', 'final', 'makeup']) {
    const schedule = buildSchedule(kind, courses, studentsOf, PLANTED[kind]);
    if (!DRY_RUN) await Exam.insertMany(schedule.map((p) => ({
      term: term._id, kind, course: p.course._id, date: p.date, startTime: p.startTime,
      durationMinutes: DEFAULT_DURATION[kind], createdBy: admin?._id,
    })));

    // What the clash report will show
    const exams = schedule.map((p) => ({
      id: String(p.course._id), courseId: String(p.course._id), courseCode: p.course.code, date: p.date, startTime: p.startTime,
      endTime: endTime(p.startTime, DEFAULT_DURATION[kind]), durationMinutes: DEFAULT_DURATION[kind],
      cohorts: (p.course.recommendedFor ?? []).filter((r) => r.semester != null).map((r) => ({ major: r.major, semester: r.semester })),
    }));
    console.log(`${kind}: ${schedule.length} exams, ${DAYS[kind][0]} to ${DAYS[kind].at(-1)}`);
    if (kind === 'final') {
      const demoFinal = schedule.find((p) => p.course.code === 'CSEN 905');
      const slot = demoFinal && alternateMidtermSlot({ date: demoFinal.date, startTime: demoFinal.startTime });
      if (slot) console.log(`  alternate-midterm example: CSEN 905 final ${demoFinal.date} ${demoFinal.startTime}-${endTime(demoFinal.startTime, DEFAULT_DURATION.final)}; alternate midterm ${slot.date} ${slot.startTime}-${slot.endTime} (ends 1 hour before final)`);
      else if (demoFinal) console.log(`  alternate-midterm example unavailable: CSEN 905 final at ${demoFinal.startTime} leaves no room for the midterm and 1-hour break`);
    }
    if (kind === 'makeup') continue;
    const cohort = cohortClashes(exams);
    const student = studentClashes(registrations, exams);
    const advising = new Set(registrations.filter((r) => r.studentType === 'advising').map((r) => String(r.student)));
    const names = new Map((await User.find({ _id: { $in: student.map((c) => c.student) } }).select('fullName studentId').lean()).map((u) => [String(u._id), u]));
    for (const c of cohort) console.log(`  cohort clash: ${c.major} ${c.semester}: ${c.exams.map((e) => e.courseCode).join(' and ')} on ${c.exams[0].date}`);
    for (const c of student) {
      const u = names.get(String(c.student));
      console.log(`  ${advising.has(String(c.student)) ? 'advising' : 'normal  '} ${u?.studentId} ${u?.fullName}: ${c.exams.map((e) => e.courseCode).join(' and ')} on ${c.exams[0].date} ${c.exams[0].startTime}`);
    }
  }
}

try {
  await connectDB();
  await seedExams();
  console.log(DRY_RUN ? 'Dry run done.' : 'Exam schedules seeded (not published).');
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
