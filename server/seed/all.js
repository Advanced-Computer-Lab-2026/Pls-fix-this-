// Runs every seed of the evaluation database in dependency order on the database in MONGO_URI.
// Every step only adds what is missing, so running it again changes nothing except the records the
// test steps reset on purpose (Jennie Ayoub's probation warnings, the reminder test term's dates and
// reminders). To start from empty: node seed/wipe.js --yes, then this. A seed that fails is
// reported and the rest still run. Every seeded account's password is Password1234!
// The evaluation checklist (what to try for each requirement, in the teams' order) is printed at the
// end by evaluation-scenario.seed.js.
//
// Left out on purpose: teams34.seed.js and team4.sprint2.seed.js (Team 4's own Spring checklist
// accounts; Spring 2026/2027 is now built for everyone by spring-term.seed.js), swapGroupStudent.seed.js
// (needs templates made in the app), seedAllAdvisingSchedules.js (winter-schedules.seed.js builds
// that term) and draft-testing.seed.js (resets one student by hand).
// Run from server/:  node seed/all.js   (or npm run seed:all)
import { spawnSync } from 'node:child_process';

const STEPS = [
  // The catalogue, the terms and the instructors
  'curriculum.seed.js',
  'terms.seed.js',
  'createInstructors.js',
  // Accounts: staff, the Evaluation DB advising students (+ the checklist's), normal students
  'evaluation.seed.js',
  'normalStudents.seed.js',
  'createTestUsers.js',
  // Winter 2026/2027, the running term: everyone's Processed timetable (David Hanna's swap history)
  'winter-schedules.seed.js',
  // The bachelor project's course and its Winter/Spring offerings (req 60)
  'bachelor.seed.js',
  // Students made after the Winter timetables on purpose (no Winter schedule): graduation plans
  // (Yara Nabil) and approved exit exams (Omar Khaled, Mariam Fouad), and Jennie Ayoub (req 118)
  'graduationPlan.seed.js',
  'exitExamPlans.seed.js',
  'probation-warning.seed.js',
  // Spring 2026/2027, the term being advised: offerings, templates, Hassan Ali's study group
  'spring-term.seed.js',
  // Summer Round 1 and Round 2 2026/2027: a published offering for every core course (not BACH 800)
  'summer-term.seed.js',
  // The study rooms of buildings C and D that students can book (room-booking feature)
  'rooms.seed.js',
  // Per-account data, once every account exists
  'wallet.seed.js',
  'notifications.seed.js',
  'mandatory-removals.seed.js',
  'activity-history.seed.js',
  // Lilian Eskaros's and Test Advising Student's extra-hours records (approved, paid, deferred,
  // cancelled), as in the earlier databases. Resets those two students' extra-hours records each run.
  'seed_req88_90_92_97.js',
  'req88.seed.js',
  // Lilian Eskaros's pending extra-hours request (BACH 800)
  'requests.seed.js',
  // Every requirement's case through the modules' services, then the checklist
  'evaluation-scenario.seed.js',
  // Fresh accounts (64-70xx) in every pending-work state of the dashboard (req 122), with notifications
  'pending-work.seed.js',
  // Sprint 3: sick leaves (one covered, one waiting for cover, one ended)
  'advisor-leave.seed.js',
];

const failed = [];
for (const file of STEPS) {
  console.log(`\n=== ${file}`);
  const { status } = spawnSync(process.execPath, [`seed/${file}`, ...process.argv.slice(2)], { stdio: 'inherit' });
  if (status !== 0) failed.push(file);
}
console.log(failed.length ? `\nFinished; these seeds reported a problem: ${failed.join(', ')}` : '\nAll seeds finished.');
