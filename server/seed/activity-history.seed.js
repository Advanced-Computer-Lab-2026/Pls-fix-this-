// Seeds example schedule activity history (reqs 123-126) so it can be tested before Team 4's
// process / reopen actions (reqs 81, 82) write real entries through logScheduleAction.
// Uses students and staff of the evaluation seed (run npm run seed:evaluation first).
// Safe to run again: it only replaces the entries it created itself (marked seeded: true).
//
//   npm run seed:activity-history
import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import ScheduleActivity from '../src/modules/activity-history/activity-history.model.js';

// [studentId, action, scheduleVersion, staff email, Cairo date-time, reopening reason]
const ENTRIES = [
  ['52-0961', 'processed', 1, 'coordinator@guc.edu.eg', '2026-10-28T10:00', null],
  ['58-1001', 'processed', 1, 'coordinator@guc.edu.eg', '2026-11-02T09:30', null],
  ['58-1003', 'processed', 1, 'sara.mahmoud@guc.edu.eg', '2026-11-03T12:15', null],
  ['58-1001', 'reopened', 1, 'coordinator@guc.edu.eg', '2026-11-05T14:00', 'Clash with a rescheduled exam'],
  ['58-1001', 'processed', 2, 'coordinator@guc.edu.eg', '2026-11-06T11:00', null],
  ['52-0961', 'reopened', 1, 'sara.mahmoud@guc.edu.eg', '2026-11-09T16:45', 'Student added a repeated course'],
];

// Cairo is UTC+2 in these weeks (winter time)
const cairo = (local) => new Date(`${local}:00+02:00`);

async function seed() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');

  const removed = await ScheduleActivity.collection.deleteMany({ seeded: true });
  if (removed.deletedCount) console.log(`Removed ${removed.deletedCount} entries from an earlier run`);

  const docs = [];
  const scheduleIds = {};
  for (const [studentId, action, version, staffEmail, local, reason] of ENTRIES) {
    const student = await User.findOne({ studentId, role: 'student' }).lean();
    const staff = await User.findOne({ gucEmail: staffEmail }).lean();
    if (!student || !staff) {
      console.log(`Skipped ${studentId} ${action}: ${!student ? `student ${studentId}` : staffEmail} not found`);
      continue;
    }
    // One schedule per student; its version goes up when it is processed again
    scheduleIds[studentId] ??= new mongoose.Types.ObjectId();
    docs.push({
      student: student._id,
      studentId,
      schedule: scheduleIds[studentId],
      scheduleVersion: version,
      action,
      staff: { userId: staff._id, name: staff.fullName, email: staff.gucEmail, role: staff.role },
      ...(reason && { reason }),
      createdAt: cairo(local),
      seeded: true,
    });
  }

  // Inserted directly so the fixed dates are kept (the model would stamp "now")
  if (docs.length) await ScheduleActivity.collection.insertMany(docs);
  console.log(`Seeded ${docs.length} schedule activity entries`);
  for (const d of docs) {
    console.log(`  ${d.createdAt.toISOString()}  ${d.studentId}  ${d.action.padEnd(9)} v${d.scheduleVersion}  ${d.staff.name}`);
  }
  await mongoose.disconnect();
}

seed().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
