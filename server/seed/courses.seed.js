// TEMP: creates catalogue courses for testing Reqs 54 and 61 until Team 3 merges the Course model.
// Existing courses are updated to this data; nothing is ever deleted.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { getCourseModel } from '../src/modules/academic-records/academic-records.model.js';

// The same model the server uses (Team 3's once merged, the temporary stand-in until then)
const Course = getCourseModel();

const mk = (code, name, recommendedSemester, { majors = ['CS', 'DMET'], courseType = 'core' } = {}) => ({
  code, name, creditHours: 4, season: 'Winter', majors, recommendedSemester, courseType, prerequisites: [],
});

const COURSES = [
  mk('MATH101', 'Mathematics I', 1),
  mk('PHYS101', 'Physics I', 1),
  mk('CSEN102', 'Introduction to Computer Science', 1),
  mk('CSEN201', 'Data Structures', 2),
  mk('CSEN301', 'Elective Topics', 3, { courseType: 'elective' }), // never mandatory when not taken
  mk('DMET501', 'Introduction to Media Engineering', 5),
  mk('NETW501', 'Computer Networks', 5),
  mk('ARCH100', 'Other major', 1, { majors: ['ARCH'] }), // must never appear for Omar or Nour
];

async function seed() {
  await connectDB();
  for (const data of COURSES) {
    const { upsertedCount } = await Course.updateOne({ code: data.code }, { $set: data }, { upsert: true });
    console.log(`${upsertedCount ? 'created' : 'updated'}  ${data.code}`);
  }
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
