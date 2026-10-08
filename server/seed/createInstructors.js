// Fills the Instructor table (there are no instructor endpoints; this is the only way in)
// Safe to run more than once: instructors that already exist (same email) are skipped.
// Run from server/: node seed/createInstructors.js
import 'dotenv/config';
import mongoose from 'mongoose';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';

const instructors = [
  { name: 'Test Lecturer 1', email: 'test.lecturer1@guc.edu.eg' },
  { name: 'Test Lecturer 2', email: 'test.lecturer2@guc.edu.eg' },
  { name: 'Test TA 1', email: 'test.ta1@guc.edu.eg' },
  { name: 'Test TA 2', email: 'test.ta2@guc.edu.eg' },
];

await mongoose.connect(process.env.MONGO_URI);

for (const data of instructors) {
  const existing = await Instructor.findOne({ email: data.email });
  const instructor = existing ?? (await Instructor.create(data));
  console.log(`${existing ? 'exists ' : 'created'}  ${instructor._id}  ${instructor.name} <${instructor.email}>`);
}

await mongoose.disconnect();
