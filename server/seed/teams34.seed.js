// Seed: adds the student accounts the Teams 3 & 4 test checklist (docs/UI_PLAN_TEAMS_3_4.md) needs
// and that no other seed provides: students whose major is CSEN or DMET, the only majors courses,
// offerings and templates use. Administrator and coordinator come from the Teams 1 & 2 seed.
// Only ADDS accounts: an email that already exists is skipped and left exactly as it is.
// Run from server/:  node seed/teams34.seed.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';

const PASSWORD = 'Password1234!';

const student = (data) => ({
  role: 'student',
  studentType: 'normal',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 5,
  academicStanding: 'good_standing',
  password: PASSWORD,
  ...data,
});

const ACCOUNTS = [
  // Two normal students of one study group: T406 assigns both, T408-T414 log in as the first
  student({ fullName: 'Team34 Normal One', gucEmail: 'team34.normal1@student.guc.edu.eg', studentId: '64-93401' }),
  student({ fullName: 'Team34 Normal Two', gucEmail: 'team34.normal2@student.guc.edu.eg', studentId: '64-93402' }),
  // Another major: assigning this one to a CSEN group is refused (T407)
  student({ fullName: 'Team34 Dmet Student', gucEmail: 'team34.dmet@student.guc.edu.eg', studentId: '64-93403', major: 'DMET' }),
  // An advising student with no schedule: My schedule shows "not available yet" (T410)
  student({ fullName: 'Team34 Advising Student', gucEmail: 'team34.advising@student.guc.edu.eg', studentId: '64-93404', studentType: 'advising' }),
];

try {
  await connectDB();
  for (const data of ACCOUNTS) {
    if (await User.exists({ gucEmail: data.gucEmail })) {
      console.log(`skipped (exists)  ${data.gucEmail}`);
      continue;
    }
    const user = await User.create(data); // create() so the password gets hashed
    console.log(`created  ${user._id}  ${user.gucEmail}  ${user.studentId}  ${user.major} semester ${user.currentSemester}  ${user.studentType}`);
  }
  console.log(`Password of the new accounts: ${PASSWORD}`);
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
