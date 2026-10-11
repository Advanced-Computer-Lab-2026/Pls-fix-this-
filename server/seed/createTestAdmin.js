// Creates a test administrator account (run from server/):
//   node seed/createTestAdmin.js <password> [email]   (email defaults to admin@guc.edu.eg)
import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';

const [password, gucEmail = 'admin@guc.edu.eg'] = process.argv.slice(2);
if (!password) {
  console.error('Usage: node seed/createTestAdmin.js <password> [email]');
  process.exit(1);
}

await mongoose.connect(process.env.MONGO_URI);

const existing = await User.findOne({ gucEmail });
if (existing) {
  existing.password = password;
  await existing.save();
  console.log(`Updated password for ${gucEmail}`);
} else {
  // create() runs the pre-save hook, so the password is stored hashed
  await User.create({ fullName: 'Test Administrator', gucEmail, role: 'administrator', password });
  console.log(`Created ${gucEmail}`);
}

await mongoose.disconnect();
