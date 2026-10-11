import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const seedNotifications = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const day = 24 * 60 * 60 * 1000;
    const hour = 60 * 60 * 1000;

    const allUsers = await User.find({ isActive: true });
    console.log(`Found ${allUsers.length} users in database`);

    let seededCount = 0;

    for (const user of allUsers) {
      const items = [];

      // 1. Common notification for everyone
      items.push({
        title: 'Welcome to Advisely!',
        message: 'Welcome to the Advisely platform. Your account is active and configured.',
        read: true,
        createdAt: new Date(Date.now() - 5 * day),
      });

      // 2. Role-specific notifications
      if (user.role === 'student' && user.studentType === 'advising') {
        items.push(
          {
            title: 'Schedule Ready for Student Review',
            message: 'Your advising schedule for Winter 2026/2027 has been reviewed by your advisor and is ready for your review.',
            read: false,
            createdAt: new Date(Date.now() - 2 * hour),
          },
          {
            title: 'Schedule Processed Successfully',
            message: 'Your schedule has been finalized and processed. You can now view your weekly grid and download your schedule PDF.',
            read: false,
            createdAt: new Date(Date.now() - 1 * day),
          },
          {
            title: 'Wallet Opening Credit Added',
            message: 'An opening balance of 1,500.00 EGP has been added to your Advisely wallet for extra-hours payments and refunds.',
            read: true,
            createdAt: new Date(Date.now() - 3 * day),
          },
          {
            title: 'Advising Preference Reminder',
            message: 'Please review your assigned courses and scheduling preferences before the advising deadline.',
            read: false,
            createdAt: new Date(Date.now() - 4 * day),
          }
        );
      } else if (user.role === 'student') {
        // Normal student
        items.push(
          {
            title: 'Standard Schedule Assigned',
            message: 'You have been assigned to your cohort study group schedule for Winter 2026/2027.',
            read: false,
            createdAt: new Date(Date.now() - 1 * day),
          },
          {
            title: 'Schedule Swap Window Open',
            message: 'Whole-schedule swaps are now open for eligible groups with matching course subjects.',
            read: false,
            createdAt: new Date(Date.now() - 2 * day),
          },
          {
            title: 'Academic Term Registration Notice',
            message: 'Course offerings for the current term have been published by the administration.',
            read: true,
            createdAt: new Date(Date.now() - 4 * day),
          }
        );
      } else if (user.role === 'advisor') {
        items.push(
          {
            title: 'New Advising Student Assigned',
            message: 'A student has been assigned to you by the advising coordinator. Please review their transcript.',
            read: false,
            createdAt: new Date(Date.now() - 3 * hour),
          },
          {
            title: 'Advising System Access Granted',
            message: 'You were added as an active advisor in the GUC advising system.',
            read: true,
            createdAt: new Date(Date.now() - 4 * day),
          },
          {
            title: 'Slot Change Request Received',
            message: 'An advising student submitted a preference note for an upcoming course slot.',
            read: false,
            createdAt: new Date(Date.now() - 1 * day),
          },
          {
            title: 'Advising Period Reminder',
            message: 'Reminder: Review pending student drafts before the advising deadline.',
            read: false,
            createdAt: new Date(Date.now() - 2 * day),
          }
        );
      } else if (user.role === 'coordinator') {
        items.push(
          {
            title: 'Mandatory Course Removal Request',
            message: 'A mandatory course removal request was submitted by an advisor and is awaiting your review.',
            read: false,
            createdAt: new Date(Date.now() - 2 * hour),
          },
          {
            title: 'Graduation Plan Submitted',
            message: 'A new graduation plan was submitted for student review and coordinator approval.',
            read: false,
            createdAt: new Date(Date.now() - 1 * day),
          },
          {
            title: 'Extra-Hours Request Awaiting Action',
            message: 'An extra-hours request for CSEN 704 is pending your decision.',
            read: false,
            createdAt: new Date(Date.now() - 2 * day),
          },
          {
            title: 'Schedule Templates Published',
            message: 'Cohort schedule templates have been published for CSEN and DMET departments.',
            read: true,
            createdAt: new Date(Date.now() - 4 * day),
          }
        );
      } else if (user.role === 'administrator') {
        items.push(
          {
            title: 'Course Catalogue Verified',
            message: 'All core and elective courses have been imported and validated in the catalogue.',
            read: true,
            createdAt: new Date(Date.now() - 3 * day),
          },
          {
            title: 'Offerings Published for Term',
            message: 'Course offerings for Winter 2026/2027 are published and available for schedule creation.',
            read: false,
            createdAt: new Date(Date.now() - 1 * day),
          },
          {
            title: 'Academic Term Registration Dates Active',
            message: 'Academic term Winter 2026/2027 dates and registration deadlines are in effect.',
            read: true,
            createdAt: new Date(Date.now() - 4 * day),
          }
        );
      }

      for (const item of items) {
        const existing = await Notification.findOne({ user: user._id, title: item.title });
        if (!existing) {
          await Notification.create({
            user: user._id,
            title: item.title,
            message: item.message,
            read: item.read,
            createdAt: item.createdAt,
          });
          seededCount++;
        }
      }
    }

    console.log(`Successfully seeded ${seededCount} new notifications.`);
  } catch (err) {
    console.error('Error seeding notifications:', err);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
};

seedNotifications();

