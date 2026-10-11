import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';

const seedWallets = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    let admin = await User.findOne({ role: 'administrator' });
    if (!admin) {
      console.log('Admin not found, finding any staff member for creator snapshot...');
      admin = await User.findOne({ role: { $in: ['administrator', 'coordinator', 'advisor'] } });
    }

    const advisingStudents = await User.find({ role: 'student', studentType: 'advising' });
    console.log(`Found ${advisingStudents.length} advising students`);

    const day = 24 * 60 * 60 * 1000;

    for (const student of advisingStudents) {
      const exists = await Wallet.findOne({ student: student._id });
      if (exists) {
        console.log(`Wallet already exists for ${student.fullName} (${student.gucEmail})`);
        continue;
      }

      const wallet = await Wallet.create({
        student: student._id,
        balance: 107450, // 1,074.50 EGP
        currency: 'EGP',
        status: 'active',
      });

      const studentRef = student.studentId ? student.studentId.replace(/[^a-zA-Z0-9]/g, '') : student._id.toString().slice(-6);

      await LedgerEntry.create({
        reference: `WAL-${studentRef}-OPN`,
        wallet: wallet._id,
        student: student._id,
        type: 'credit',
        amount: 150000,
        balanceAfter: 150000,
        source: 'opening_balance',
        description: 'Opening balance',
        createdAt: new Date(Date.now() - 3 * day),
      });

      await LedgerEntry.create({
        reference: `WAL-${studentRef}-ADJ`,
        wallet: wallet._id,
        student: student._id,
        type: 'debit',
        amount: 42550,
        balanceAfter: 107450,
        source: 'admin_adjustment',
        description: 'Semester extra-hours charge',
        createdBy: {
          userId: admin?._id,
          name: admin?.fullName || 'System Administrator',
          email: admin?.gucEmail || 'admin@guc.edu.eg',
          role: admin?.role || 'administrator',
        },
        createdAt: new Date(Date.now() - day),
      });

      console.log(`Created wallet & ledger entries for ${student.fullName} (${student.gucEmail}) - Balance: 1,074.50 EGP`);
    }

    console.log('Wallet seeding complete.');
  } catch (error) {
    console.error('Error seeding wallets:', error);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
};

seedWallets();

