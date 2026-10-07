// TEMP: creates catalogue courses for testing Req 54 until Team 3 merges the Course model; skips any that exist, never deletes
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { getCourseModel } from '../src/modules/academic-records/academic-records.model.js';

// The same model the server uses (Team 3's once merged, the temporary stand-in until then)
const Course = getCourseModel();

const mk = (code, name, majors = ['CS', 'DMET']) => ({
  code, name, creditHours: 4, season: 'Winter', majors, prerequisites: [],
});

const COURSES = [
  mk('MATH101', 'Mathematics I'),
  mk('PHYS101', 'Physics I'),
  mk('CSEN102', 'Introduction to Computer Science'),
  mk('DMET501', 'Introduction to Media Engineering'),
  mk('NETW501', 'Computer Networks'),
  mk('CSEN201', 'Data Structures'),
  mk('ARCH100', 'Other major', ['ARCH']), // must never appear for Omar or Nour
];

async function seed() {
  await connectDB();
  for (const data of COURSES) {
    const existing = await Course.findOne({ code: data.code });
    const course = existing ?? (await Course.create(data));
    console.log(`${existing ? 'exists ' : 'created'}  ${data.code}  ${course._id}`);
  }
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});