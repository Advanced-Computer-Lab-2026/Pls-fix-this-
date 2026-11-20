// Creates the student accounts the "GUC Advising" Postman collection needs and that no other seed
// provides: two normal CSEN semester 1 students without a schedule, a normal DMET student and a
// deactivated student. Prints their ids for the Postman environment.
// Safe to run more than once. Run from the server folder:
//   node seed/createPostmanScenarioUsers.js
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
  currentSemester: 1,
  academicStanding: 'good_standing',
  password: PASSWORD,
  ...data,
});

const students = [
  student({ fullName: 'Postman Normal One', gucEmail: 'postman.normal1@student.guc.edu.eg', studentId: '61-9801' }),
  student({ fullName: 'Postman Normal Two', gucEmail: 'postman.normal2@student.guc.edu.eg', studentId: '61-9802' }),
  student({ fullName: 'Postman Dmet Student', gucEmail: 'postman.dmet@student.guc.edu.eg', studentId: '61-9803', major: 'DMET' }),
  student({ fullName: 'Postman Inactive Student', gucEmail: 'postman.inactive@student.guc.edu.eg', studentId: '61-9804', isActive: false }),
];

try {
  await connectDB();
  for (const data of students) {
    const existing = await User.findOne({ gucEmail: data.gucEmail });
    const user = existing ?? (await User.create(data)); // create() so the password gets hashed
    console.log(`${existing ? 'exists ' : 'created'}  ${user._id}  ${user.gucEmail}  ${user.studentId}`);
  }
} catch (err) {
  console.error('Failed:', err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
