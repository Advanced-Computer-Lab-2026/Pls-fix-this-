
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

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
        password: 'Password123!',
        isActive: true,
        inAdvisingSystem: true,
      });

      console.log('Advisor 2 created');
    } else {
      console.log('Advisor 2 already exists');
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
        password: 'Password123!',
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
        password: 'Password123!',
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
        password: 'Password123!',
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
    await seedWelcomeNotification(advisingStudent);
    await seedWelcomeNotification(normalStudent);
    await seedWelcomeNotification(lilian);

    // --------------------------------------------------
    // Print results
    // --------------------------------------------------
    console.log('\n========== TEST USERS ==========');

    console.log('\nAdvisor 2');
    console.log('Name:', advisor2.fullName);
    console.log('Email:', advisor2.gucEmail);
    console.log('Password: Password123!');
    console.log('ID:', advisor2._id);

    console.log('\nAdvising Student');
    console.log('Name:', advisingStudent.fullName);
    console.log('Email:', advisingStudent.gucEmail);
    console.log('Password: Password123!');
    console.log('ID:', advisingStudent._id);

    console.log('\nNormal Student');
    console.log('Name:', normalStudent.fullName);
    console.log('Email:', normalStudent.gucEmail);
    console.log('Password: Password123!');
    console.log('ID:', normalStudent._id);
    
    console.log('\nLilian Eskaros');
    console.log('Name:', lilian.fullName);
    console.log('Email:', lilian.gucEmail);
    console.log('Password: Password123!');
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


