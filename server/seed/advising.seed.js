// Creates the users Team 5's features are tried with. Existing users (same email) are updated to
// this data, except their password; nothing is ever deleted. Run first: the other Team 5 seeds use them.
// Run from server/:  node seed/advising.seed.js   (or npm run seed:team5 for all Team 5 seeds)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';

const PASSWORD = 'Password1234!';

// The advisor the Team 5 test checklist logs in with (created by seed/teams12.seed.js). Youssef is
// assigned to them so "My assigned students" (T504) has a result; Ahmed takes him if they don't exist.
const CHECKLIST_ADVISOR_EMAIL = 'advisor@guc.edu.eg';

// Majors use Team 3's values (CSEN, DMET), the same as courses, offerings and templates
const student = (data) => ({ role: 'student', faculty: 'MET', academicStanding: 'good_standing', ...data });

async function upsert(data) {
  const existing = await User.findOne({ gucEmail: data.gucEmail });
  if (existing) {
    await User.updateOne({ _id: existing._id }, { $set: data });
    return User.findById(existing._id);
  }
  // create() runs the pre('save') hook, so the password gets hashed
  return User.create({ ...data, password: PASSWORD });
}

async function seed() {
  await connectDB();

  const advisor = await upsert({
    fullName: 'Ahmed Advisor',
    gucEmail: 'ahmed.advisor@guc.edu.eg',
    role: 'advisor',
    inAdvisingSystem: true,
  });
  const coordinator = await upsert({ fullName: 'Mona Coordinator', gucEmail: 'mona.coordinator@guc.edu.eg', role: 'coordinator' });
  const admin = await upsert({ fullName: 'Adam Admin', gucEmail: 'adam.admin@guc.edu.eg', role: 'administrator' });
  const checklistAdvisor = await User.findOne({ gucEmail: CHECKLIST_ADVISOR_EMAIL, role: 'advisor' });
  if (!checklistAdvisor) console.log(`note: ${CHECKLIST_ADVISOR_EMAIL} not found (run seed/teams12.seed.js); Youssef goes to Ahmed`);

  const users = [
    advisor,
    coordinator,
    admin,
    await upsert(student({ fullName: 'Omar Hassan', gucEmail: 'omar.hassan@student.guc.edu.eg', studentId: '58-1001', studentType: 'advising', major: 'CSEN', currentSemester: 5, gpa: 3.75, academicStanding: 'probation', advisingReasons: ['probation'], advisorId: advisor._id })),
    await upsert(student({ fullName: 'Nour Adel', gucEmail: 'nour.adel@student.guc.edu.eg', studentId: '58-1002', studentType: 'advising', major: 'DMET', currentSemester: 4, gpa: 3.2, advisingReasons: ['failed_courses'] })),
    // A course failed (F) and one missed (FA), neither retaken yet: req 61 lists both (T517)
    await upsert(student({ fullName: 'Youssef Samir', gucEmail: 'youssef.samir@student.guc.edu.eg', studentId: '58-1003', studentType: 'advising', major: 'CSEN', currentSemester: 3, advisingReasons: ['failed_courses', 'unattended_courses'], advisorId: (checklistAdvisor ?? advisor)._id })),
    await upsert(student({ fullName: 'Laila Mostafa', gucEmail: 'laila.mostafa@student.guc.edu.eg', studentId: '61-1004', studentType: 'normal', major: 'CSEN', currentSemester: 3, gpa: 1.8 })),
  ];

  for (const user of users) console.log(`${user.role.padEnd(13)} ${user._id}  ${user.gucEmail}`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
