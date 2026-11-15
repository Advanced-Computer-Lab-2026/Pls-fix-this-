import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';

await mongoose.connect(process.env.MONGO_URI);

await User.create([
  { fullName: 'Test Coordinator', gucEmail: 'coordinator@guc.edu.eg', role: 'coordinator', password: 'Password1234!' },
  { fullName: 'Test Advisor', gucEmail: 'advisor@guc.edu.eg', role: 'advisor', password: 'Password1234!' },
  {
    fullName: 'Test Student', gucEmail: 'student@student.guc.edu.eg', role: 'student', password: 'Password1234!',
    studentId: '64-12345', studentType: 'normal', faculty: 'MET', major: 'CS', currentSemester: 5, academicStanding: 'good_standing',
  },
]);

console.log('Test users created');
await mongoose.disconnect();