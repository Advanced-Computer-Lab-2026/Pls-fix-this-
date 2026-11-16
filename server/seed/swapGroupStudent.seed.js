// A normal student with a schedule that has swap groups, for trying the Swap groups page (req 34).
// Creates Omar Khaled (CSEN, semester 3, normal) if missing, then assigns him to the first published
// CSEN semester 3 group of the ongoing term through the schedules service, the same path the
// coordinator's "Assign students" page uses (schedule, its slots and the seat counts together).
// Swap groups are the term's other published groups with exactly the same courses, so the term
// needs at least two such groups; the script checks that and says which ones he will see.
// Running it again changes nothing. Password: Password1234!
// Run from server/:  node seed/swapGroupStudent.seed.js   (or npm run seed:swap)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { LectureGroup, TutorialGroup } from '../src/modules/schedules/schedules.model.js';
import { assignStudents, getMySwapGroups } from '../src/modules/schedules/schedules.service.js';

const PASSWORD = 'Password1234!';
const STUDENT = {
  fullName: 'Omar Khaled',
  gucEmail: 'omar.khaled@student.guc.edu.eg',
  studentId: '58-2301',
  major: 'CSEN',
  currentSemester: 3,
  academicStanding: 'good_standing',
  gpa: 2.0,
};

try {
  await connectDB();

  // 1. the student
  let student = await User.findOne({ gucEmail: STUDENT.gucEmail });
  if (student) {
    console.log(`exists   ${student.studentId}  ${student.fullName}`);
  } else {
    // create() hashes the password in pre('save')
    student = await User.create({
      ...STUDENT,
      role: 'student',
      studentType: 'normal',
      faculty: 'MET',
      password: PASSWORD,
      isActive: true,
    });
    console.log(`created  ${student.studentId}  ${student.fullName}  ${student.major} sem ${student.currentSemester}`);
  }

  // 2. the ongoing term and its published groups for his major and semester
  const now = new Date();
  const term = await AcademicTerm.findOne({ startDate: { $lte: now }, endDate: { $gte: now } }).lean();
  if (!term) throw new Error('No ongoing term: run npm run seed:evaluation first');
  const lectureGroups = await LectureGroup.find({ termId: term._id, major: STUDENT.major, semester: STUDENT.currentSemester })
    .sort({ lectureGroupNum: 1 })
    .lean();
  const groups = await TutorialGroup.find({ lectureGroupId: { $in: lectureGroups.map((g) => g._id) }, status: 'Published' })
    .sort({ tutorialNum: 1 })
    .lean();
  if (groups.length < 2) {
    throw new Error(`Swap groups need two published ${STUDENT.major} semester ${STUDENT.currentSemester} groups in ${term.season} ${term.academicYear}; found ${groups.length}`);
  }
  const lectureNum = (group) => lectureGroups.find((g) => String(g._id) === String(group.lectureGroupId)).lectureGroupNum;
  const target = [...groups].sort((a, b) => lectureNum(a) - lectureNum(b) || a.tutorialNum - b.tutorialNum)[0];

  // 3. the assignment, by a coordinator (the schedule records who made it)
  const coordinator = await User.findOne({ role: 'coordinator' }).lean();
  if (!coordinator) throw new Error('No coordinator account: run npm run seed:evaluation first');
  const result = await assignStudents(
    { termId: String(term._id), tutorialGroupId: String(target._id), studentIds: [String(student._id)] },
    coordinator._id
  );
  console.log(`${result.students[0].outcome.padEnd(8)} group ${result.group}, ${term.season} ${term.academicYear}`);

  // 4. what the Swap groups page will show him
  const swap = await getMySwapGroups({ id: String(student._id), role: 'student' });
  console.log(`swap     current ${swap.currentGroup}; can swap to: ${swap.groups.map((g) => g.group).join(', ') || 'none'}`);
  console.log(`login    ${STUDENT.gucEmail} / ${PASSWORD}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
