// Puts the accounts of the Teams 1 & 2 test checklist (docs/UI_PLAN_TEAMS_1_2.md) into the state
// the checks start from. Run it before a rehearsal and again after, since the checks change data
// (an advisor is removed, advisors are reassigned, a password is reset).
// Never deletes anything and is safe to run again: missing accounts are created, existing ones are
// updated. Passwords of these test accounts ARE reset to the ones the checklist documents.
// Run from server/:  node seed/teams12.seed.js
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const student = (data) => ({ role: 'student', faculty: 'MET', academicStanding: 'good_standing', ...data });

// The checklist's accounts and passwords
const ACCOUNTS = {
  admin: { password: 'Password1234!', data: { fullName: 'Test Admin', gucEmail: 'admin@guc.edu.eg', role: 'administrator' } },
  coordinator: { password: 'Password1234!', data: { fullName: 'Test Coordinator', gucEmail: 'coordinator@guc.edu.eg', role: 'coordinator' } },
  // Starts outside the advising system: T28 adds it
  advisor: { password: 'Password1234!', data: { fullName: 'Test Advisor', gucEmail: 'advisor@guc.edu.eg', role: 'advisor', inAdvisingSystem: false } },
  // In the advising system with one student: T29 (already added) and T30 (remove, unassigns a student)
  advisor2: { password: 'Password1234!', data: { fullName: 'Advisor 2', gucEmail: 'advisor2@guc.edu.eg', role: 'advisor', inAdvisingSystem: true } },
  normal: {
    password: 'Password1234!',
    data: student({ fullName: 'Test Student', gucEmail: 'student@student.guc.edu.eg', studentId: '64-12345', studentType: 'normal', major: 'CS', currentSemester: 5 }),
  },
  advising: {
    password: 'Password1234!',
    data: student({ fullName: 'Test Advising Student', gucEmail: 'test.advising@student.guc.edu.eg', studentId: '64-90001', studentType: 'advising', major: 'CSEN', currentSemester: 7 }),
  },
};

// A second advisor in the advising system, so T32 can assign and then reassign. Not logged in to,
// so its password is left alone.
const SECOND_ADVISOR_EMAIL = 'test.advisor@guc.edu.eg';

async function upsertAccount({ password, data }) {
  let user = await User.findOne({ gucEmail: data.gucEmail }).select('+password');
  if (!user) user = new User(data);
  else user.set(data);
  user.isActive = true;
  // Assigned and saved, so the pre-save hook hashes it
  user.password = password;
  await user.save();
  return user;
}

// Makes `advisor` the student's current advisor, closing any open history entry
async function assignAdvisor(studentUser, advisor) {
  if (String(studentUser.advisorId) === String(advisor._id)) return;
  const now = new Date();
  const history = (studentUser.advisorHistory ?? []).map((entry) => (entry.to ? entry : { ...entry.toObject(), to: now }));
  studentUser.advisorHistory = [...history, { advisor: advisor._id, assignedAt: now, to: null }];
  studentUser.advisorId = advisor._id;
  await studentUser.save();
}

// A wallet with an opening credit and one debit, created once. Ledger entries are append-only, so an
// existing wallet is left exactly as it is.
async function ensureWallet(studentUser, admin) {
  if (await Wallet.exists({ student: studentUser._id })) return 'kept';
  const wallet = await Wallet.create({ student: studentUser._id, balance: 107450, currency: 'EGP' });
  const day = 24 * 60 * 60 * 1000;
  await LedgerEntry.create({
    reference: `SEED-T12-${studentUser.studentId}-1`,
    wallet: wallet._id,
    student: studentUser._id,
    type: 'credit',
    amount: 150000,
    balanceAfter: 150000,
    source: 'opening_balance',
    description: 'Opening balance',
    createdAt: new Date(Date.now() - 2 * day),
  });
  await LedgerEntry.create({
    reference: `SEED-T12-${studentUser.studentId}-2`,
    wallet: wallet._id,
    student: studentUser._id,
    type: 'debit',
    amount: 42550,
    balanceAfter: 107450,
    source: 'admin_adjustment',
    description: 'Correction',
    createdBy: { userId: admin._id, name: admin.fullName, email: admin.gucEmail, role: admin.role },
    createdAt: new Date(Date.now() - day),
  });
  return 'created';
}

// Two unread notifications per account, an older and a newer one (T15: newest first, mark read)
async function resetNotifications(user) {
  const hour = 60 * 60 * 1000;
  const notes = [
    { title: 'Welcome to Advisely', message: 'Your account is ready. Your profile shows your details.', age: 26 * hour },
    { title: 'Schedule update', message: 'There is news about your schedule for this term.', age: hour / 4 },
  ];
  for (const { title, message, age } of notes) {
    const createdAt = new Date(Date.now() - age);
    await Notification.updateOne(
      { user: user._id, title },
      { $set: { message, read: false, createdAt, updatedAt: createdAt } },
      { upsert: true, timestamps: false }
    );
  }
}

async function seed() {
  await connectDB();

  const users = {};
  for (const [key, account] of Object.entries(ACCOUNTS)) users[key] = await upsertAccount(account);

  const second = await User.findOneAndUpdate(
    { gucEmail: SECOND_ADVISOR_EMAIL, role: 'advisor' },
    { $set: { inAdvisingSystem: true, isActive: true } },
    { returnDocument: 'after' }
  );
  if (!second) console.warn(`${SECOND_ADVISOR_EMAIL} does not exist: T32 can assign but not reassign`);

  await assignAdvisor(users.advising, users.advisor2);
  const wallet = await ensureWallet(users.advising, users.admin);
  for (const user of Object.values(users)) await resetNotifications(user);

  for (const user of Object.values(users)) console.log(`${user.role.padEnd(13)} ${user._id}  ${user.gucEmail}`);
  console.log(`advisor2 advises ${users.advising.gucEmail}; wallet ${wallet}; 2 unread notifications each`);
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
