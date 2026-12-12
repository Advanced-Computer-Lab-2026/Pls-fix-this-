// Entry point: connect to MongoDB and start the server
import dotenv from 'dotenv';
dotenv.config();
import app from './src/app.js';
import { connectDB } from './src/config/db.js';
import { assertAuthConfig } from './src/config/auth.js';
import { startScheduledJobs, DAY, HOUR } from './src/shared/services/scheduler.service.js';
import { endDueLeaves } from './src/modules/advisor-leaves/advisor-leaves.service.js';
import { probationWarningJob } from './src/modules/probation-warnings/probation-warnings.service.js';
import { deadlineReminderJob } from './src/modules/deadline-reminders/deadline-reminders.service.js';
import { driftCheckJob } from './src/modules/plan_recovery/plan_recovery.service.js';
import { roomBookingJob } from './src/modules/room-bookings/room-bookings.service.js';
import { clashReminderJob } from './src/modules/exams/exams.service.js';

const PORT = process.env.PORT || 5000;

async function bootstrap() {
  assertAuthConfig();
  // Behind a proxy (Cloudflare, Render) the client's address arrives in X-Forwarded-For, and the rate
  // limits need it. TRUST_PROXY is the number of proxies in front of the app.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));
  await connectDB();
  app.listen(PORT, () => {
    console.log(`API listening on http://localhost:${PORT}`);
  });
  // Scheduled jobs: req 118 probation warnings (daily), req 121 advising-deadline reminders
  // (every 6 hours, so a reminder goes out close to 3 days / 1 day before the deadline)
  startScheduledJobs([
    { name: 'probation-warnings', everyMs: DAY, run: probationWarningJob },
    { name: 'deadline-reminders', everyMs: 6 * HOUR, run: deadlineReminderJob },
    // Sprint 3: sick leaves whose return date has come end, and their students go back to their advisor
    { name: 'advisor-leaves', everyMs: HOUR, run: () => endDueLeaves() },
    // Extra feature (Living plan): students whose accepted graduation plan went off track, and their
    // advisors, are told once per new off-plan course
    { name: 'plan-drift-check', everyMs: 3 * HOUR, run: driftCheckJob },
    // Study-room bookings: reminders about an hour before, and bookings a new class now uses are cancelled
    { name: 'room-bookings', everyMs: HOUR / 4, run: roomBookingJob },
    // Exam clashes: open cases close to their deadline remind the student and the advisor (once)
    { name: 'exam-clash-reminders', everyMs: 6 * HOUR, run: clashReminderJob },
  ]);
}
bootstrap();
