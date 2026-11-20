// server/scripts/createTestAdvisor.js  (delete after use)
import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';

await mongoose.connect(process.env.MONGO_URI); // use your env variable name
await User.create({
  fullName: 'Test Advisor',
  gucEmail: 'test.advisor@guc.edu.eg',
  role: 'advisor',
  password: 'Password1234!',
});
console.log('created');
process.exit(0);