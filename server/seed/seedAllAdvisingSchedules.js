import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';

const seedAllAdvisingSchedules = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    // 1. Get term Winter 2026/2027
    const term = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Winter' })
      || await AcademicTerm.findOne();
    if (!term) throw new Error('No academic term found');
    console.log('Term:', term.name, term._id);

    const admin = (await User.findOne({ role: 'administrator' })) || (await User.findOne({ role: 'coordinator' }));

    // Helper: Ensure Course Offering
    async function ensureOffering(code, eligibleGroups = [{ major: 'CSEN', semester: 5 }]) {
      const course = await Course.findOne({ code });
      if (!course) {
        console.warn(`Course ${code} not found in DB`);
        return null;
      }
      let offering = await CourseOffering.findOne({ course: course._id, term: term._id });
      if (!offering) {
        const groupKeys = eligibleGroups.map((g) => `${g.major}-${g.semester}`);
        offering = await CourseOffering.create({
          course: course._id,
          term: term._id,
          eligibleGroups,
          groupKeys,
          status: 'published',
          publishedAt: new Date(),
          publishedBy: admin._id,
          createdBy: admin._id,
        });
        console.log(`Created offering for ${code}`);
      }
      return { course, offering };
    }

    // Helper: Ensure Slot
    async function ensureSlot(offeringObj, { type, groupNumber, lectureGroup, day, startTime, endTime, room, maxCapacity = 40 }) {
      if (!offeringObj) return null;
      const { course, offering } = offeringObj;
      let slot = await Slot.findOne({
        offering: offering._id,
        type,
        groupNumber,
        day,
        startTime,
      });
      if (!slot) {
        slot = await Slot.create({
          offering: offering._id,
          term: term._id,
          course: course._id,
          type,
          groupNumber,
          lectureGroup: type === 'Lecture' ? undefined : (lectureGroup || 1),
          day,
          startTime,
          endTime,
          room,
          maxCapacity,
        });
        console.log(`Created ${codeSlot(course.code, type, groupNumber, day, startTime)}`);
      }
      return slot;
    }

    function codeSlot(code, type, num, day, time) {
      return `${code} ${type} ${num} (${day} ${time})`;
    }

    // 2. Setup offerings and slots
    const csen301 = await ensureOffering('CSEN 301', [{ major: 'CSEN', semester: 3 }]);
    const csen704 = await ensureOffering('CSEN 704', [{ major: 'CSEN', semester: 7 }]);
    const csen501 = await ensureOffering('CSEN 501', [{ major: 'CSEN', semester: 5 }]);
    const csen602 = await ensureOffering('CSEN 602', [{ major: 'CSEN', semester: 6 }]);
    const dmet501 = await ensureOffering('DMET 501', [{ major: 'DMET', semester: 5 }]);
    const csen901 = await ensureOffering('CSEN 901', [{ major: 'CSEN', semester: 9 }]);

    // Create extra slots so tracks are fully non-clashing
    const slotCSEN301_Lec1 = await ensureSlot(csen301, { type: 'Lecture', groupNumber: 1, day: 'Sun', startTime: '15:45', endTime: '17:15', room: 'C5 201' });
    const slotCSEN301_Tut1 = await ensureSlot(csen301, { type: 'Tutorial', groupNumber: 1, day: 'Tue', startTime: '08:15', endTime: '09:45', room: 'C5 202' });
    const slotCSEN301_Lab1 = await ensureSlot(csen301, { type: 'Lab', groupNumber: 1, day: 'Thu', startTime: '11:45', endTime: '13:15', room: 'C5 201' });

    const slotCSEN301_Lec2 = await ensureSlot(csen301, { type: 'Lecture', groupNumber: 2, day: 'Sat', startTime: '08:15', endTime: '09:45', room: 'C7 800' });
    const slotCSEN301_Tut2 = await ensureSlot(csen301, { type: 'Tutorial', groupNumber: 2, day: 'Sun', startTime: '13:45', endTime: '15:15', room: 'A2 105' });
    const slotCSEN301_Lab2 = await ensureSlot(csen301, { type: 'Lab', groupNumber: 2, day: 'Sun', startTime: '08:15', endTime: '09:45', room: 'D4 208' });

    const slotCSEN704_Lec = await ensureSlot(csen704, { type: 'Lecture', groupNumber: 1, day: 'Mon', startTime: '10:15', endTime: '11:45', room: 'H14' });
    const slotCSEN704_Lab = await ensureSlot(csen704, { type: 'Lab', groupNumber: 1, day: 'Wed', startTime: '10:15', endTime: '11:45', room: 'C6.101' });

    const slotCSEN501_Lec = await ensureSlot(csen501, { type: 'Lecture', groupNumber: 1, day: 'Sat', startTime: '10:15', endTime: '11:45', room: 'C7 202' });
    const slotCSEN501_Tut = await ensureSlot(csen501, { type: 'Tutorial', groupNumber: 1, day: 'Mon', startTime: '08:15', endTime: '09:45', room: 'C3 105' });
    const slotCSEN501_Lab = await ensureSlot(csen501, { type: 'Lab', groupNumber: 1, day: 'Wed', startTime: '13:45', endTime: '15:15', room: 'D4 102' });

    const slotCSEN602_Lec = await ensureSlot(csen602, { type: 'Lecture', groupNumber: 1, day: 'Sun', startTime: '10:15', endTime: '11:45', room: 'B4 110' });
    const slotCSEN602_Tut = await ensureSlot(csen602, { type: 'Tutorial', groupNumber: 1, day: 'Tue', startTime: '11:45', endTime: '13:15', room: 'B4 112' });

    const slotDMET501_Lec = await ensureSlot(dmet501, { type: 'Lecture', groupNumber: 1, day: 'Tue', startTime: '10:15', endTime: '11:45', room: 'C2 201' });
    const slotDMET501_Tut = await ensureSlot(dmet501, { type: 'Tutorial', groupNumber: 1, day: 'Thu', startTime: '08:15', endTime: '09:45', room: 'C2 204' });

    const slotCSEN901_Lec = await ensureSlot(csen901, { type: 'Lecture', groupNumber: 1, day: 'Sun', startTime: '11:45', endTime: '13:15', room: 'H12' });
    const slotCSEN901_Tut = await ensureSlot(csen901, { type: 'Tutorial', groupNumber: 1, day: 'Tue', startTime: '13:45', endTime: '15:15', room: 'C7 101' });

    // 3. Define distinct non-clashing schedule tracks:
    const tracks = [
      // Track 0 (Lilian Eskaros track: CSEN 301 + CSEN 704)
      {
        name: 'CSEN 301 (G1) + CSEN 704',
        slots: [slotCSEN301_Lec1, slotCSEN301_Tut1, slotCSEN301_Lab1, slotCSEN704_Lec, slotCSEN704_Lab].filter(Boolean),
      },
      // Track 1 (Database & OS track: CSEN 501 + CSEN 602)
      {
        name: 'CSEN 501 + CSEN 602',
        slots: [slotCSEN501_Lec, slotCSEN501_Tut, slotCSEN501_Lab, slotCSEN602_Lec, slotCSEN602_Tut].filter(Boolean),
      },
      // Track 2 (Media Engineering & Data Structures track: CSEN 301 G2 + DMET 501)
      {
        name: 'CSEN 301 (G2) + DMET 501',
        slots: [slotCSEN301_Lec2, slotCSEN301_Tut2, slotCSEN301_Lab2, slotDMET501_Lec, slotDMET501_Tut].filter(Boolean),
      },
      // Track 3 (AI & OS track: CSEN 901 + CSEN 602 + CSEN 704)
      {
        name: 'CSEN 901 + CSEN 602 + CSEN 704',
        slots: [slotCSEN901_Lec, slotCSEN901_Tut, slotCSEN602_Lec, slotCSEN704_Lec, slotCSEN704_Lab].filter(Boolean),
      },
      // Track 4 (Database & Advanced Lab: CSEN 501 + CSEN 704)
      {
        name: 'CSEN 501 + CSEN 704 + DMET 501',
        slots: [slotCSEN501_Lec, slotCSEN501_Tut, slotCSEN501_Lab, slotCSEN704_Lec, slotDMET501_Lec, slotDMET501_Tut].filter(Boolean),
      },
    ];

    // 4. Assign schedules to all advising students
    const advisingStudents = await User.find({ role: 'student', studentType: 'advising' }).sort({ gucEmail: 1 });
    console.log(`\nAssigning distinct schedules to ${advisingStudents.length} advising students:`);

    for (let i = 0; i < advisingStudents.length; i++) {
      const student = advisingStudents[i];
      // Keep Lilian on Track 0, distribute others across tracks 0..4
      const trackIndex = student.gucEmail === 'lilian.eskaros@student.guc.edu.eg' ? 0 : (i % tracks.length);
      const chosenTrack = tracks[trackIndex];

      // Upsert Schedule
      let schedule = await Schedule.findOne({ student: student._id, termId: term._id });
      if (!schedule) {
        schedule = await Schedule.create({
          student: student._id,
          termId: term._id,
          studentType: 'advising',
          status: 'Processed',
          version: 1,
          processedAt: new Date(),
          createdBy: admin._id,
          updatedBy: admin._id,
        });
      } else {
        schedule.status = 'Processed';
        schedule.processedAt = new Date();
        schedule.studentType = 'advising';
        await schedule.save();
      }

      // Re-link ScheduleSlots
      await ScheduleSlot.deleteMany({ scheduleId: schedule._id });
      for (const s of chosenTrack.slots) {
        await ScheduleSlot.create({
          scheduleId: schedule._id,
          slotId: s._id,
        });
      }

      console.log(`✓ ${student.fullName} (${student.gucEmail}) -> Track ${trackIndex}: ${chosenTrack.name} (${chosenTrack.slots.length} slots)`);
    }

    console.log('\nAll advising students now have distinct, non-clashing schedules.');
  } catch (error) {
    console.error('Error seeding schedules:', error);
  } finally {
    await mongoose.disconnect();
    console.log('Disconnected from MongoDB');
  }
};

seedAllAdvisingSchedules();

