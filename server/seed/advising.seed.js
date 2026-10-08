// Creates a few users for testing advising; skips any that already exist, never deletes
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';

const PASSWORD = 'Password123!';

const student = (data) => ({ role: 'student', faculty: 'MET', academicStanding: 'good_standing', ...data });

async function findOrCreate(data) {
  // create() runs the pre('save') hook, so the password gets hashed
  return (await User.findOne({ gucEmail: data.gucEmail })) ?? User.create({ ...data, password: PASSWORD });
}

async function seed() {
  await connectDB();

  const advisor = await findOrCreate({ fullName: 'Ahmed Advisor', gucEmail: 'ahmed.advisor@guc.edu.eg', role: 'advisor' });
  const admin = await findOrCreate({ fullName: 'Adam Admin', gucEmail: 'adam.admin@guc.edu.eg', role: 'administrator' });

  const users = [
    advisor,
    admin,
    await findOrCreate(student({ fullName: 'Omar Hassan', gucEmail: 'omar.hassan@student.guc.edu.eg', studentId: '58-1001', studentType: 'advising', major: 'CS', currentSemester: 5, gpa: 3.9, academicStanding: 'probation', advisingReasons: ['probation'], advisorId: advisor._id })),
    await findOrCreate(student({ fullName: 'Nour Adel', gucEmail: 'nour.adel@student.guc.edu.eg', studentId: '58-1002', studentType: 'advising', major: 'DMET', currentSemester: 4, gpa: 3.1, advisingReasons: ['failed_courses'] })),
    await findOrCreate(student({ fullName: 'Laila Mostafa', gucEmail: 'laila.mostafa@student.guc.edu.eg', studentId: '61-1004', studentType: 'normal', major: 'CS', currentSemester: 3, gpa: 1.8 })),
  ];

  for (const user of users) console.log(`${user.role.padEnd(8)} ${user._id}  ${user.gucEmail}`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
