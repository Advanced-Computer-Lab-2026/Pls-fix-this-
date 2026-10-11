import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';

const seedSchedule = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    // 1. Find student Lilian Eskaros
    const student = await User.findOne({ gucEmail: 'lilian.eskaros@student.guc.edu.eg' });
    if (!student) {
      console.error('Student lilian.eskaros@student.guc.edu.eg not found');
      return;
    }
    console.log('Found student:', student.fullName, student.gucEmail, student.studentType);

    // 2. Find running term Winter 2026/2027
    const term = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Winter' })
      || await AcademicTerm.findOne();
    if (!term) {
      console.error('No academic term found');
      return;
    }
    console.log('Using academic term:', term.name, term._id);

    // 3. Find admin/staff user for creator fields
    const admin = (await User.findOne({ role: 'administrator' })) || student;

    // 4. Ensure CSEN 704 offering and slots exist
    const csen704 = await Course.findOne({ code: 'CSEN 704' });
    let csen704Offering = null;
    if (csen704) {
      csen704Offering = await CourseOffering.findOne({ course: csen704._id, term: term._id });
      if (!csen704Offering) {
        csen704Offering = await CourseOffering.create({
          course: csen704._id,
          term: term._id,
          eligibleGroups: [{ major: 'CSEN', semester: 7 }],
          groupKeys: ['CSEN-7'],
          status: 'published',
          publishedAt: new Date(),
          publishedBy: admin._id,
          createdBy: admin._id,
        });
        console.log('Created offering for CSEN 704');
      }

      // Check/create slots for CSEN 704
      const existingLec = await Slot.findOne({ offering: csen704Offering._id, type: 'Lecture', day: 'Mon', startTime: '10:15' });
      if (!existingLec) {
        await Slot.create({
          offering: csen704Offering._id,
          term: term._id,
          course: csen704._id,
          type: 'Lecture',
          groupNumber: 1,
          day: 'Mon',
          startTime: '10:15',
          endTime: '11:45',
          room: 'H14',
          maxCapacity: 40,
        });
        console.log('Created CSEN 704 Lecture slot');
      }

      const existingLab = await Slot.findOne({ offering: csen704Offering._id, type: 'Lab', day: 'Wed', startTime: '10:15' });
      if (!existingLab) {
        await Slot.create({
          offering: csen704Offering._id,
          term: term._id,
          course: csen704._id,
          type: 'Lab',
          groupNumber: 1,
          lectureGroup: 1,
          day: 'Wed',
          startTime: '10:15',
          endTime: '11:45',
          room: 'C6.101',
          maxCapacity: 20,
        });
        console.log('Created CSEN 704 Lab slot');
      }
    }

    // 5. Gather slots for schedule:
    // CSEN 301 Lecture 1, Tutorial 1, Lab 1
    // CSEN 704 Lecture 1, Lab 1
    const slotsToAssign = await Slot.find({
      term: term._id,
      $or: [
        { day: 'Sun', startTime: '15:45', type: 'Lecture' }, // CSEN 301 Lec
        { day: 'Tue', startTime: '08:15', type: 'Tutorial' }, // CSEN 301 Tut
        { day: 'Thu', startTime: '11:45', type: 'Lab' }, // CSEN 301 Lab
        { day: 'Mon', startTime: '10:15', type: 'Lecture' }, // CSEN 704 Lec
        { day: 'Wed', startTime: '10:15', type: 'Lab' }, // CSEN 704 Lab
      ],
    }).populate('course', 'code name');

    console.log(`Assigning ${slotsToAssign.length} slots:`);
    for (const s of slotsToAssign) {
      console.log(`  - ${s.course?.code} ${s.type} ${s.groupNumber}: ${s.day} ${s.startTime}-${s.endTime} (${s.room})`);
    }

    // 6. Create or update Schedule
    let schedule = await Schedule.findOne({ student: student._id, termId: term._id });
    if (!schedule) {
      schedule = await Schedule.create({
        student: student._id,
        termId: term._id,
        studentType: student.studentType || 'advising',
        status: 'Processed',
        version: 1,
        processedAt: new Date(),
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      console.log('Created schedule document for', student.gucEmail);
    } else {
      schedule.status = 'Processed';
      schedule.processedAt = new Date();
      schedule.studentType = student.studentType || 'advising';
      await schedule.save();
      console.log('Updated existing schedule document for', student.gucEmail);
    }

    // 7. Link slots via ScheduleSlot
    await ScheduleSlot.deleteMany({ scheduleId: schedule._id });
    for (const slot of slotsToAssign) {
      await ScheduleSlot.create({
        scheduleId: schedule._id,
        slotId: slot._id,
      });
    }

    console.log(`Linked ${slotsToAssign.length} ScheduleSlots successfully.`);
    console.log('Schedule seeding finished.');
  } catch (error) {
    console.error('Error seeding schedule:', error);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
};

seedSchedule();

