// Seed personal planner deadlines for one student so Vota's heatmap can be demonstrated.
// Run from server/: SEED_STUDENT_EMAIL=student@student.guc.edu.eg node seed/planner.seed.js
// If no email is supplied, the first active student is used. Existing demo rows are updated,
// never duplicated or deleted.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import PersonalDeadline from '../src/modules/planner/personalDeadline.model.js';
import { listTerms } from '../src/modules/academicTerms/academicTerms.service.js';
import { pickCurrentTerm } from '../src/modules/chatbot/chatbot.rules.js';

const DEMO = [
  { title: 'Review lecture notes', date: '2026-12-13', category: 'Study', note: 'Light preparation task' },
  { title: 'Database project checkpoint', date: '2026-12-15', category: 'Project', note: 'Submit the first draft' },
  { title: 'Software engineering presentation', date: '2026-12-17', category: 'Presentation', note: 'Prepare slides and demo' },
  { title: 'Algorithms revision', date: '2026-12-18', category: 'Study', note: 'Focus on graph algorithms' },
  { title: 'Networks project deadline', date: '2026-12-22', category: 'Project', note: 'Final submission' },
];

try {
  await connectDB();
  const student = process.env.SEED_STUDENT_EMAIL
    ? await User.findOne({ gucEmail: process.env.SEED_STUDENT_EMAIL, role: 'student' })
    : await User.findOne({ role: 'student', isActive: true }).sort({ createdAt: 1 });
  if (!student) throw new Error('No active student found. Set SEED_STUDENT_EMAIL to a student email.');
  const term = pickCurrentTerm(await listTerms());
  if (!term) throw new Error('No current academic term found. Run the term seed first.');

  for (const data of DEMO) {
    const item = await PersonalDeadline.findOneAndUpdate(
      { student: student._id, term: term._id, title: data.title },
      { ...data, student: student._id, term: term._id, status: 'Active' },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`seeded  ${item.date}  ${item.category.padEnd(13)} ${item.title}`);
  }
  console.log(`Student: ${student.fullName} <${student.gucEmail}>`);
  console.log(`Term: ${term.name}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
