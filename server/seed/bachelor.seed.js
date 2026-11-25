// Req 60 (Team 5): the bachelor project, so an Advisor can add it to an eligible student's draft.
//   1. the catalogue course BACH 800 (from curriculum.csv), when the database doesn't have it yet
//   2. a published offering in Winter 2026/2027 and Spring 2026/2027 (the two seasons the project
//      can be taken in), open to CSEN and DMET semester 8, each with one weekly supervision meeting
//      (Lecture 1) so its slot can be assigned like any course
// Safe to run again: what already exists is kept. Run from server/:  node seed/bachelor.seed.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';

const PROJECT = {
  code: 'BACH 800',
  name: 'Bachelor Project',
  courseType: 'core',
  faculty: 'MET',
  recommendedFor: [{ major: 'CSEN', semester: 8 }, { major: 'DMET', semester: 8 }],
  offeringSeasons: ['Winter', 'Spring'],
  lectureHours: 2,
  tutorialHours: 0,
  labHours: 0,
  creditHours: 2,
  prerequisites: [],
};
const TERMS = [
  { season: 'Winter', academicYear: '2026/2027' },
  { season: 'Spring', academicYear: '2026/2027' },
];
const GROUPS = [{ major: 'CSEN', semester: 8 }, { major: 'DMET', semester: 8 }];
// The weekly supervision meeting: Thursday, 5th period, in the project lab
const MEETING = { day: 'Thu', startTime: '15:45', endTime: '17:15', room: 'C7.BACH', maxCapacity: 200 };

await connectDB();
const admin = await User.findOne({ role: 'administrator' }).lean();
if (!admin) throw new Error('No administrator account: run the user seeds first');

let course = await Course.findOne({ code: PROJECT.code });
if (!course) {
  course = await Course.create(PROJECT);
  console.log(`course     ${PROJECT.code} ${PROJECT.name} created`);
} else {
  console.log(`course     ${PROJECT.code} already exists`);
}

for (const t of TERMS) {
  const term = await AcademicTerm.findOne(t).lean();
  if (!term) {
    console.log(`skipped    ${t.season} ${t.academicYear}: the term does not exist`);
    continue;
  }
  let offering = await CourseOffering.findOne({ course: course._id, term: term._id });
  if (!offering) {
    offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups: GROUPS,
      groupKeys: GROUPS.map((g) => `${g.major}-${g.semester}`),
      status: 'published', publishedAt: new Date(), publishedBy: admin._id, createdBy: admin._id,
    });
  }
  if (!(await Slot.exists({ offering: offering._id }))) {
    await Slot.create({ offering: offering._id, term: term._id, course: course._id, type: 'Lecture', groupNumber: 1, ...MEETING });
  }
  console.log(`offering   ${PROJECT.code} in ${t.season} ${t.academicYear}: published, Lecture 1 ${MEETING.day} ${MEETING.startTime}`);
}

await mongoose.disconnect();
