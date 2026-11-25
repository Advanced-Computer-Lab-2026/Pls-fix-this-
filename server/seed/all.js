// Runs every seed in dependency order on the database in MONGO_URI (add-only: run seed/wipe.js --yes
// first to start from empty). A seed that fails is reported and the rest still run.
// Every seeded account's password is Password1234!
// swapGroupStudent.seed.js is left out: it needs templates made in the app first, and
// team4.sprint2.seed.js already gives team34.normal1 and team34.normal2 groups they can swap.
// seedAllAdvisingSchedules.js is left out too: winter-schedules.seed.js rebuilds that term for everyone.
// Run from server/:  node seed/all.js   (or npm run seed:all)
import { spawnSync } from 'node:child_process';

const STEPS = [
  'curriculum.seed.js',
  'terms.seed.js',
  'createInstructors.js',
  'evaluation.seed.js',
  'normalStudents.seed.js',
  'teams34.seed.js',
  'createTestUsers.js',
  'team4.sprint2.seed.js',
  // Full Winter 2026/2027 timetables for every student (after Team 4's Spring data, which it leaves alone)
  'winter-schedules.seed.js',
  // The bachelor project's course and Winter/Spring offerings (Team 5, req 60); after the Winter rebuild
  'bachelor.seed.js',
  'wallet.seed.js',
  'notifications.seed.js',
  'mandatory-removals.seed.js',
  'activity-history.seed.js',
  'requests.seed.js',
  // Req 118: Jennie Ayoub, on probation two semesters in a row (gets the warning on the next check)
  'probation-warning.seed.js',
];

const failed = [];
for (const file of STEPS) {
  console.log(`\n=== ${file}`);
  const { status } = spawnSync(process.execPath, [`seed/${file}`], { stdio: 'inherit' });
  if (status !== 0) failed.push(file);
}
console.log(failed.length ? `\nFinished; these seeds reported a problem: ${failed.join(', ')}` : '\nAll seeds finished.');
