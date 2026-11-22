import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';

const admin = {
  fullName: 'Test Administrator',
  gucEmail: 'admin@guc.edu.eg',
  role: 'administrator',
  password: 'Password1234!',
};

await mongoose.connect(process.env.MONGO_URI);

if (await User.exists({ gucEmail: admin.gucEmail })) {
  console.log('skipped (exists):', admin.gucEmail);
} else {
  const u = await User.create(admin); // create() so the password gets hashed
  console.log(`administrator ${u.gucEmail} _id = ${u._id}`);
}

await mongoose.disconnect();
