// Creates what Team 5's academic records read, using Teams 3 and 4's real models:
//   1. catalogue courses (Team 3) that are missing; existing courses (same code) are left as they are
//   2. the academic records of the advising students from advising.seed.js
//   3. their current courses: a published offering with one lecture slot in the running term (Team 3)
//      and a processed schedule holding it (Team 4)
// Skips anything that exists; never deletes. Run advising.seed.js and terms.seed.js first.
// Run from server/:  node seed/academic-records.seed.js   (or npm run seed:team5 for all Team 5 seeds)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import { getCurrentTerm } from '../src/modules/academicTerms/academicTerms.service.js';

// recommendedFor: the semester each major takes the course in (none for electives)
const both = (semester) => [{ major: 'CSEN', semester }, { major: 'DMET', semester }];
const COURSES = [
  { code: 'MATH 101', name: 'Mathematics I', courseType: 'core', recommendedFor: both(1) },
  { code: 'PHYS 101', name: 'Physics I', courseType: 'core', recommendedFor: both(1) },
  { code: 'CSEN 102', name: 'Introduction to Computer Science', courseType: 'core', recommendedFor: both(1) },
  { code: 'CSEN 201', name: 'Data Structures', courseType: 'core', recommendedFor: both(2) },
  { code: 'CSEN 301', name: 'Elective Topics', courseType: 'elective', recommendedFor: [{ major: 'CSEN' }] },
  { code: 'DMET 501', name: 'Introduction to Media Engineering', courseType: 'core', recommendedFor: both(5) },
  { code: 'NETW 501', name: 'Computer Networks', courseType: 'core', recommendedFor: both(5) },
];

// Graded attempts per student; years and seasons in Team 3's term format
const RECORDS = {
  // On probation: GPA (4.0 + 3.7 + 3.3 + 4.0) / 4 = 3.75, at or above the 3.70 line (req 59)
  '58-1001': [
    ['MATH 101', '2023/2024', 'Winter', 'D'],
    ['PHYS 101', '2023/2024', 'Winter', 'F'],
    ['PHYS 101', '2023/2024', 'Winter', 'D+', 'First Makeup'],
    ['CSEN 102', '2023/2024', 'Spring', 'C-'],
    ['NETW 501', '2024/2025', 'Winter', 'D'],
  ],
  '58-1002': [
    ['MATH 101', '2023/2024', 'Winter', 'C+'],
    ['DMET 501', '2023/2024', 'Spring', 'FA'],
    ['DMET 501', '2023/2024', 'Spring', 'F', 'First Makeup'],
    ['DMET 501', '2023/2024', 'Spring', 'D+', 'Second Makeup'],
  ],
  // Latest attempts still F and FA, so the mandatory candidates show "Failed" and "Unattended".
  // Good standing: GPA (1.0 + 5.0 + 5.0) / 3 = 3.67, below the 3.70 probation line (req 59)
  '58-1003': [
    ['MATH 101', '2025/2026', 'Winter', 'A'],
    ['PHYS 101', '2025/2026', 'Winter', 'F'],
    ['CSEN 102', '2025/2026', 'Winter', 'FA'],
  ],
};

// The course each student is registered in this term (their processed schedule)
const CURRENT = { '58-1001': 'DMET 501', '58-1002': 'CSEN 102', '58-1003': 'CSEN 201' };

const ADMIN_EMAIL = 'adam.admin@guc.edu.eg';

async function seedCourses() {
  const byCode = new Map();
  for (const data of COURSES) {
    const existing = await Course.findOne({ code: data.code, deletedAt: null });
    // 2 lecture + 2 tutorial hours: 4 credit hours, as Team 3's calcCreditHours would give
    const course =
      existing ??
      (await Course.create({
        ...data,
        lectureHours: 2,
        tutorialHours: 2,
        labHours: 0,
        creditHours: 4,
        faculty: 'MET',
        offeringSeasons: ['Winter', 'Spring'],
      }));
    console.log(`${existing ? 'exists ' : 'created'}  course ${data.code}`);
    byCode.set(data.code, course);
  }
  return byCode;
}

async function seedRecord(student, courses) {
  const existing = await AcademicRecord.findOne({ student: student._id });
  if (existing) return console.log(`exists   record ${student.studentId}`);

  const entries = RECORDS[student.studentId].map(([code, academicYear, season, grade, attempt = 'Regular']) => {
    const course = courses.get(code);
    return {
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      academicYear,
      season,
      grade,
      attempt,
    };
  });
  await AcademicRecord.create({ student: student._id, studentId: student.studentId, entries });
  console.log(`created  record ${student.studentId}`);
}

// A published offering of the course in the term with one lecture slot, and a processed
// schedule of the student holding that slot
async function seedCurrentCourse(student, course, term, admin) {
  const offering =
    (await CourseOffering.findOne({ course: course._id, term: term._id })) ??
    (await CourseOffering.create({
      course: course._id,
      term: term._id,
      eligibleGroups: [{ major: student.major, semester: student.currentSemester }],
      groupKeys: [`${student.major}-${student.currentSemester}`],
      status: 'published',
      publishedAt: new Date(),
      publishedBy: admin._id,
      createdBy: admin._id,
    }));
  const slot =
    (await Slot.findOne({ offering: offering._id, type: 'Lecture', groupNumber: 1 })) ??
    (await Slot.create({
      offering: offering._id,
      term: term._id,
      course: course._id,
      type: 'Lecture',
      groupNumber: 1,
      day: 'Sun',
      startTime: '08:30',
      endTime: '10:00',
      room: 'H14',
      maxCapacity: 100,
    }));

  let schedule = await Schedule.findOne({ student: student._id, termId: term._id });
  if (schedule && schedule.status !== 'Processed') {
    return console.log(`skipped  current course of ${student.studentId}: their schedule is ${schedule.status}`);
  }
  schedule ??= await Schedule.create({
    student: student._id,
    termId: term._id,
    studentType: student.studentType,
    status: 'Processed',
    processedAt: new Date(),
    version: 1,
    createdBy: admin._id,
  });
  const linked = await ScheduleSlot.findOne({ scheduleId: schedule._id, slotId: slot._id });
  if (!linked) {
    await ScheduleSlot.create({ scheduleId: schedule._id, slotId: slot._id });
    await Slot.updateOne({ _id: slot._id }, { $inc: { assignedCount: 1 } }); // the student takes a seat
  }
  console.log(`${linked ? 'exists ' : 'created'}  ${student.studentId} registered in ${course.code}, ${term.name}`);
}

async function seed() {
  await connectDB();
  const courses = await seedCourses();

  const term = await getCurrentTerm();
  const admin = await User.findOne({ gucEmail: ADMIN_EMAIL, role: 'administrator' });
  if (!term) console.log('skipped  current courses: no term is running today (run seed/terms.seed.js first)');
  if (!admin) console.log(`skipped  current courses: ${ADMIN_EMAIL} not found (run seed/advising.seed.js first)`);

  for (const studentId of Object.keys(RECORDS)) {
    const student = await User.findOne({ studentId, role: 'student' });
    if (!student) {
      console.log(`skipped  ${studentId}: student not found (run seed/advising.seed.js first)`);
      continue;
    }
    await seedRecord(student, courses);
    if (term && admin) await seedCurrentCourse(student, courses.get(CURRENT[studentId]), term, admin);
  }
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
