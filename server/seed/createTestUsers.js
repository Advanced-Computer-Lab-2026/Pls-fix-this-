
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI;

const seedUsers = async () => {
  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    const seedWelcomeNotification = async (user) => {
      if (!user) return;
      const title = 'Welcome to Advisely!';
      const existing = await Notification.findOne({ user: user._id, title });
      if (!existing) {
        await Notification.create({
          user: user._id,
          title,
          message: 'We are glad to have you on board. Check out your dashboard to get started!',
          read: false,
        });
        console.log(`Seeded welcome notification for ${user.fullName}`);
      }
    };

    const ensureWallet = async (studentUser, adminUser) => {
      if (!studentUser || studentUser.role !== 'student' || studentUser.studentType !== 'advising') return;
      const exists = await Wallet.findOne({ student: studentUser._id });
      if (exists) return;

      const wallet = await Wallet.create({
        student: studentUser._id,
        balance: 107450,
        currency: 'EGP',
        status: 'active',
      });

      const day = 24 * 60 * 60 * 1000;
      const studentRef = studentUser.studentId ? studentUser.studentId.replace(/[^a-zA-Z0-9]/g, '') : studentUser._id.toString().slice(-6);

      await LedgerEntry.create({
        reference: `WAL-${studentRef}-OPN`,
        wallet: wallet._id,
        student: studentUser._id,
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
        student: studentUser._id,
        type: 'debit',
        amount: 42550,
        balanceAfter: 107450,
        source: 'admin_adjustment',
        description: 'Semester extra-hours charge',
        createdBy: {
          userId: adminUser?._id,
          name: adminUser?.fullName || 'System Administrator',
          email: adminUser?.gucEmail || 'admin@guc.edu.eg',
          role: adminUser?.role || 'administrator',
        },
        createdAt: new Date(Date.now() - day),
      });

      console.log(`Seeded wallet for ${studentUser.fullName}`);
    };

    // --------------------------------------------------
    // 1. Create Advisor 2
    // --------------------------------------------------
    let advisor2 = await User.findOne({
      gucEmail: 'advisor2@guc.edu.eg',
    }).select('+password');

    if (!advisor2) {
      advisor2 = await User.create({
        fullName: 'Advisor 2',
        gucEmail: 'advisor2@guc.edu.eg',
        role: 'advisor',
        password: 'Password1234!',
        isActive: true,
        inAdvisingSystem: true,
      });

      console.log('Advisor 2 created');
    } else {
      console.log('Advisor 2 already exists');
    }

    // --------------------------------------------------
    // 1b. Create Advisor Mohamed Amr Omar
    // --------------------------------------------------
    let mohamedAmr = await User.findOne({
      gucEmail: 'mohamed.amr-omar@guc.edu.eg',
    }).select('+password');

    if (!mohamedAmr) {
      mohamedAmr = await User.create({
        fullName: 'Mohamed Amr Omar',
        gucEmail: 'mohamed.amr-omar@guc.edu.eg',
        role: 'advisor',
        password: 'Password1234!',
        isActive: true,
        inAdvisingSystem: true,
      });

      console.log('Mohamed Amr Omar created');
    } else {
      console.log('Mohamed Amr Omar already exists');
    }

    // --------------------------------------------------
    // 1c. Create Advisor Meriam Khalifa
    // --------------------------------------------------
    let meriamKhalifa = await User.findOne({
      gucEmail: 'meriam.khalifa@guc.edu.eg',
    }).select('+password');

    if (!meriamKhalifa) {
      meriamKhalifa = await User.create({
        fullName: 'Meriam Khalifa',
        gucEmail: 'meriam.khalifa@guc.edu.eg',
        role: 'advisor',
        password: 'Password1234!',
        isActive: true,
        inAdvisingSystem: true,
      });

      console.log('Meriam Khalifa created');
    } else {
      console.log('Meriam Khalifa already exists');
    }

    // --------------------------------------------------
    // 2. Create Advising Student
    // --------------------------------------------------
    let advisingStudent = await User.findOne({
      gucEmail: 'test.advising@student.guc.edu.eg',
    });

    if (!advisingStudent) {
      advisingStudent = await User.create({
        fullName: 'Test Advising Student',
        gucEmail: 'test.advising@student.guc.edu.eg',
        role: 'student',
        password: 'Password1234!',
        studentId: '64-90001',
        studentType: 'advising',
        faculty: 'MET',
        major: 'CSEN',
        currentSemester: 7,
        academicStanding: 'good_standing',

        advisorId: advisor2._id,

        advisorHistory: [
          {
            advisor: advisor2._id,
            assignedBy: advisor2._id,
          },
        ],

        isActive: true,
      });

      console.log('Advising student created');
    } else {
      console.log('Advising student already exists');
    }

    // --------------------------------------------------
    // 3. Create Normal Student
    // --------------------------------------------------
    let normalStudent = await User.findOne({
      gucEmail: 'test.normal@student.guc.edu.eg',
    });

    if (!normalStudent) {
      normalStudent = await User.create({
        fullName: 'Test Normal Student',
        gucEmail: 'test.normal@student.guc.edu.eg',
        role: 'student',
        password: 'Password1234!',
        studentId: '64-90002',
        studentType: 'normal',
        faculty: 'MET',
        major: 'CSEN',
        currentSemester: 7,
        academicStanding: 'good_standing',

        advisorId: advisor2._id,

        advisorHistory: [
          {
            advisor: advisor2._id,
            assignedBy: advisor2._id,
          },
        ],

        isActive: true,
      });

      console.log('Normal student created');
    } else {
      console.log('Normal student already exists');
    }

    // --------------------------------------------------
    // 4. Create Lilian Eskaros
    // --------------------------------------------------
    let lilian = await User.findOne({
      gucEmail: 'lilian.eskaros@student.guc.edu.eg',
    });

    if (!lilian) {
      lilian = await User.create({
        fullName: 'Lilian Eskaros',
        gucEmail: 'lilian.eskaros@student.guc.edu.eg',
        role: 'student',
        password: 'Password1234!',
        studentId: '64-90003',
        studentType: 'normal',
        faculty: 'MET',
        major: 'Computer Engineering',
        currentSemester: 7,
        academicStanding: 'good_standing',
        
        // You can assign an advisor if needed, or leave it blank
        advisorId: advisor2._id,
        advisorHistory: [
          {
            advisor: advisor2._id,
            assignedBy: advisor2._id,
          },
        ],
        isActive: true,
      });

      console.log('Lilian Eskaros created');
    } else {
      console.log('Lilian Eskaros already exists');
    }

    // --------------------------------------------------
    // Seed Notifications
    // --------------------------------------------------
    await seedWelcomeNotification(advisor2);
    await seedWelcomeNotification(mohamedAmr);
    await seedWelcomeNotification(meriamKhalifa);
    await seedWelcomeNotification(advisingStudent);
    await seedWelcomeNotification(normalStudent);
    await seedWelcomeNotification(lilian);

    // --------------------------------------------------
    // Seed Wallets
    // --------------------------------------------------
    const adminUser = await User.findOne({ role: 'administrator' });
    const allAdvisingStudents = await User.find({ role: 'student', studentType: 'advising' });
    for (const s of allAdvisingStudents) {
      await ensureWallet(s, adminUser);
    }

    // --------------------------------------------------
    // Print results
    // --------------------------------------------------
    console.log('\n========== TEST USERS ==========');

    console.log('\nAdvisor Meriam Khalifa');
    console.log('Name:', meriamKhalifa.fullName);
    console.log('Email:', meriamKhalifa.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', meriamKhalifa._id);

    console.log('\nAdvisor Mohamed Amr Omar');
    console.log('Name:', mohamedAmr.fullName);
    console.log('Email:', mohamedAmr.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', mohamedAmr._id);

    console.log('\nAdvisor 2');
    console.log('Name:', advisor2.fullName);
    console.log('Email:', advisor2.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', advisor2._id);

    console.log('\nAdvising Student');
    console.log('Name:', advisingStudent.fullName);
    console.log('Email:', advisingStudent.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', advisingStudent._id);

    console.log('\nNormal Student');
    console.log('Name:', normalStudent.fullName);
    console.log('Email:', normalStudent.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', normalStudent._id);
    
    console.log('\nLilian Eskaros');
    console.log('Name:', lilian.fullName);
    console.log('Email:', lilian.gucEmail);
    console.log('Password: Password1234!');
    console.log('ID:', lilian._id);

    console.log('\n================================');

  } catch (error) {
    console.error('Error creating test users:', error);
  } finally {
    await mongoose.disconnect();
    console.log('\nDisconnected from MongoDB');
  }
};

seedUsers();


