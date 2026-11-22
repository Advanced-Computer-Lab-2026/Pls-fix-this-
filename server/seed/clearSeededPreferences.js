// One-off cleanup: deletes the sample scheduling preferences an older requests.seed.js saved for
// two test students (58-1003 and 58-3012), so their preferences page starts empty. Touches only
// those two students' preferences; nothing else.
// Run from server/:  node seed/clearSeededPreferences.js
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';

const SEEDED_STUDENTS = ['58-1003', '58-3012'];

try {
  await connectDB();
  const students = await User.find({ studentId: { $in: SEEDED_STUDENTS } }, '_id studentId').lean();
  const { deletedCount } = await SchedulePreference.deleteMany({ student: { $in: students.map((s) => s._id) } });
  console.log(`Deleted ${deletedCount} saved preference record(s) of ${students.map((s) => s.studentId).join(', ') || 'no matching students'}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
