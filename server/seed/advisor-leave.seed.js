// Sprint 3: sick leaves for the evaluation, made through the module's own services (the same checks
// and notifications as the app):
//   Nadine Saleh   on sick leave, her students covered by Sara Mahmoud (accepted)
//   Hossam Fawzy   on sick leave, waiting for cover: offered to Test Advisor (advisor@guc.edu.eg) and
//                  Advisor 2, so signing in as advisor@guc.edu.eg shows a cover request to accept
//   Advisor 2      an earlier leave covered by Sara Mahmoud, already ended (the history)
// Runs once: when any sick leave exists it changes nothing. Run from server/ after npm run seed:all:
//   node seed/advisor-leave.seed.js        (npm run seed:all runs it last)
import dotenv from 'dotenv';
// No emails while seeding: the advisors' addresses are on the real GUC domain. Set before dotenv,
// which never overrides a variable that is already set, so the cover email is skipped (and logged).
process.env.EMAIL_FROM_NOTIFY = '';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AdvisorLeave from '../src/modules/advisor-leaves/advisor-leaves.model.js';
import { fileLeave, setGroups, respond, endLeave } from '../src/modules/advisor-leaves/advisor-leaves.service.js';
import { findAdviseeIds } from '../src/modules/advisors/service.js';

const asUser = (u) => ({ id: String(u._id), name: u.fullName, email: u.gucEmail, role: u.role });
const inDays = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const byEmail = (gucEmail) => User.findOne({ gucEmail });

// Files a leave for an advisor and offers all their students to the candidates as one group
async function leaveWithOffer(coordinator, advisor, candidates, days, reason) {
  const leave = await fileLeave(asUser(coordinator), { advisorId: String(advisor._id), expectedReturn: inDays(days), reason });
  const students = (await findAdviseeIds(advisor._id)).map(String);
  if (!students.length) return { leave, students };
  await setGroups(asUser(coordinator), leave.id, { groups: [{ students, candidates: candidates.map((c) => String(c._id)) }] });
  return { leave, students };
}

async function seed() {
  await connectDB();
  if (await AdvisorLeave.exists({})) {
    console.log('skipped    sick leaves already exist');
    return;
  }
  const [coordinator, nadine, hossam, advisor2, sara, testAdvisor] = await Promise.all([
    User.findOne({ role: 'coordinator', isActive: true }),
    byEmail('nadine.saleh@guc.edu.eg'),
    byEmail('hossam.fawzy@guc.edu.eg'),
    byEmail('advisor2@guc.edu.eg'),
    byEmail('sara.mahmoud@guc.edu.eg'),
    byEmail('advisor@guc.edu.eg'),
  ]);
  if (!coordinator || !nadine || !hossam || !advisor2 || !sara || !testAdvisor) {
    throw new Error('The coordinator or the advisors are missing: run npm run seed:all first');
  }
  const groupOf = async (leaveId) => (await AdvisorLeave.findById(leaveId).lean()).groups[0];

  // 1. Advisor 2: an earlier leave, covered by Sara, then ended (in the history)
  const past = await leaveWithOffer(coordinator, advisor2, [sara], 5, 'Surgery');
  if (past.students.length) await respond(asUser(sara), past.leave.id, String((await groupOf(past.leave.id))._id), true);
  await endLeave(past.leave.id, coordinator._id, 'ended_early');
  console.log(`ended      Advisor 2: ${past.students.length} students covered by Sara Mahmoud, then back`);

  // 2. Nadine Saleh: on leave now, covered by Sara
  const now = await leaveWithOffer(coordinator, nadine, [sara, advisor2], 14, 'Flu');
  if (now.students.length) await respond(asUser(sara), now.leave.id, String((await groupOf(now.leave.id))._id), true);
  console.log(`covered    Nadine Saleh: ${now.students.length} students covered by Sara Mahmoud for 14 days`);

  // 3. Hossam Fawzy: on leave, waiting for Test Advisor or Advisor 2 to accept
  const waiting = await leaveWithOffer(coordinator, hossam, [testAdvisor, advisor2], 10, 'Back injury');
  console.log(`waiting    Hossam Fawzy: ${waiting.students.length} students offered to Test Advisor and Advisor 2`);
}

try {
  await seed();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
