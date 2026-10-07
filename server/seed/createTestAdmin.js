// Creates a test administrator account (run from server/):
//   node seed/createTestAdmin.js <password>
import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';

const password = process.argv[2];
if (!password) {
  console.error('Usage: node seed/createTestAdmin.js <password>');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);

const gucEmail = 'admin@guc.edu.eg';
if (await User.exists({ gucEmail })) {
  console.log(`${gucEmail} already exists`);
} else {
  // create() runs the pre-save hook, so the password is stored hashed
  await User.create({ fullName: 'Test Administrator', gucEmail, role: 'administrator', password });
  console.log(`Created ${gucEmail}`);
}

await mongoose.disconnect();
