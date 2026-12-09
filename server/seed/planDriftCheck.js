// Runs the Living plan's drift check now, instead of waiting for the scheduled job (every 3 hours):
// every student whose accepted graduation plan went off track, and their Advisor, gets one
// notification per new off-plan course. Running it again sends nothing new.
//
//   npm run plan-recovery:check
//
// For a demo: npm run seed:plan-recovery (which resets what was already reported), then this.
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { runDriftCheck } from '../src/modules/plan_recovery/plan_recovery.service.js';

try {
  await connectDB();
  const { checked, notified, failed } = await runDriftCheck();
  console.log(`Checked ${checked} accepted graduation plans`);
  for (const n of notified) console.log(`  ${n.studentId}: notified about ${n.courses.join(', ')}`);
  if (!notified.length) console.log('  Nothing new to report');
  for (const f of failed) console.error(`  ${f.studentId} failed: ${f.error}`);
  if (failed.length) process.exitCode = 1;
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
