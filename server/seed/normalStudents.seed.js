// Normal (non-advising) students for trying the student list, profiles and standard schedules.
// No wallets (only advising students have one) and no schedules: the coordinator assigns them to a
// schedule group in the app (req 30). Adds the students that are missing (same email); existing
// ones are left as they are. Password: Password1234!
// Run from server/:  node seed/normalStudents.seed.js   (npm run seed:evaluation runs it too)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';

const PASSWORD = 'Password1234!';

// GPA on the German scale (0.7 best, 5.0 worst); studentId in the XX-XXXX format
const NORMAL_STUDENTS = [
  // A real inbox, for trying the email features
  { fullName: 'David Hanna', gucEmail: 'david.hanna@student.guc.edu.eg', studentId: '58-3001', major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', gpa: 1.9 },
  { fullName: 'Ziad Mahmoud', gucEmail: 'ziad.mahmoud@student.guc.edu.eg', studentId: '61-1142', major: 'CSEN', currentSemester: 1, academicStanding: 'good_standing', gpa: 1.8 },
  { fullName: 'Nada Ibrahim', gucEmail: 'nada.ibrahim@student.guc.edu.eg', studentId: '61-1207', major: 'DMET', currentSemester: 1, academicStanding: 'good_standing', gpa: 2.1 },
  { fullName: 'Hassan Ali', gucEmail: 'hassan.ali@student.guc.edu.eg', studentId: '58-2215', major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', gpa: 2.4 },
  { fullName: 'Farah Nabil', gucEmail: 'farah.nabil@student.guc.edu.eg', studentId: '58-2290', major: 'DMET', currentSemester: 3, academicStanding: 'good_standing', gpa: 1.6 },
  { fullName: 'Yassin Ehab', gucEmail: 'yassin.ehab@student.guc.edu.eg', studentId: '55-1830', major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', gpa: 2.9 },
  { fullName: 'Malak Sherif', gucEmail: 'malak.sherif@student.guc.edu.eg', studentId: '55-1877', major: 'DMET', currentSemester: 5, academicStanding: 'probation', gpa: 3.8 },
  { fullName: 'Seif Amr', gucEmail: 'seif.amr@student.guc.edu.eg', studentId: '52-1452', major: 'CSEN', currentSemester: 7, academicStanding: 'good_standing', gpa: 2.2 },
  { fullName: 'Jana Hesham', gucEmail: 'jana.hesham@student.guc.edu.eg', studentId: '52-1509', major: 'DMET', currentSemester: 9, academicStanding: 'good_standing', gpa: 1.5 },
  // Added for the evaluation checklist: Hassan Ali's study group (CSEN 3), for the Spring swaps
  // (reqs 34-39) and group assignment (req 30); spring-term.seed.js puts the first four in groups
  { fullName: 'Omar Nabil', gucEmail: 'omar.nabil@student.guc.edu.eg', studentId: '58-4101', major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', gpa: 2.0 },
  { fullName: 'Salma Fathy', gucEmail: 'salma.fathy@student.guc.edu.eg', studentId: '58-4102', major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', gpa: 1.7 },
  { fullName: 'Mazen Adel', gucEmail: 'mazen.adel@student.guc.edu.eg', studentId: '58-4103', major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', gpa: 2.6 },
  { fullName: 'Laila Hosny', gucEmail: 'laila.hosny@student.guc.edu.eg', studentId: '58-4104', major: 'CSEN', currentSemester: 3, academicStanding: 'good_standing', gpa: 2.2 },
  // A deactivated account (req 10 activates it; it cannot log in until then)
  { fullName: 'Tamer Wagdy', gucEmail: 'tamer.wagdy@student.guc.edu.eg', studentId: '58-4105', major: 'CSEN', currentSemester: 5, academicStanding: 'good_standing', gpa: 2.3, isActive: false },
];

try {
  await connectDB();
  for (const data of NORMAL_STUDENTS) {
    const existing = await User.findOne({ gucEmail: data.gucEmail });
    if (existing) {
      console.log(`exists   ${existing.studentId ?? '-'}  ${existing.fullName}`);
      continue;
    }
    // create() hashes the password in pre('save')
    const user = await User.create({
      ...data,
      role: 'student',
      studentType: 'normal',
      faculty: 'MET',
      password: PASSWORD,
      isActive: data.isActive ?? true,
    });
    console.log(`created  ${user.studentId}  ${user.fullName.padEnd(14)} ${user.major} sem ${user.currentSemester}  ${user.academicStanding}`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
