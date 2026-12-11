// Test data for the double swap (extra feature) and its Postman collection
// (postman/double-swap.postman_collection.json).
// Three normal CSEN semester 4 students in the Winter 2026/2027 term, each in another published
// group with exactly the same courses:
//   dswap.me      in L1/T1   the student who takes the paths
//   dswap.first   in L1/T2   will ask for L1/T1  -> direct path  L1/T1 -> L1/T2
//   dswap.second  in L1/T3   will ask for L1/T2  -> double path  L1/T1 -> L1/T2 -> L1/T3
// The two requests are made by the collection itself (req 35), not here.
// Running it again puts all three back in their groups and deletes their swap requests, so the
// collection can be run again from the start. Password: Password1234!
// Run from server/:  node seed/doubleSwap.seed.js   (or npm run seed:double-swap)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import User from '../src/modules/users/user.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { LectureGroup, TutorialGroup } from '../src/modules/schedules/schedules.model.js';
import { SwapRequest } from '../src/modules/swaps/swaps.model.js';
import { assignStudents, getMySwapGroups } from '../src/modules/schedules/schedules.service.js';

const PASSWORD = 'Password1234!';
const TERM = { season: 'Winter', academicYear: '2026/2027' };
const SCOPE = { major: 'CSEN', semester: 4 }; // all three groups have free seats
const STUDENTS = [
  { key: 'me', fullName: 'Double Swap Me', gucEmail: 'dswap.me@student.guc.edu.eg', studentId: '58-9901', tutorialNum: 1 },
  { key: 'first', fullName: 'Double Swap First', gucEmail: 'dswap.first@student.guc.edu.eg', studentId: '58-9902', tutorialNum: 2 },
  { key: 'second', fullName: 'Double Swap Second', gucEmail: 'dswap.second@student.guc.edu.eg', studentId: '58-9903', tutorialNum: 3 },
];

try {
  await connectDB();

  // 1. the term (its swap deadline must not have passed) and the three published groups under L1
  const term = await AcademicTerm.findOne(TERM).lean();
  if (!term) throw new Error(`No ${TERM.season} ${TERM.academicYear} term: run npm run seed:evaluation first`);
  if (new Date(term.swapDeadline) <= new Date()) {
    throw new Error(`The swap deadline of ${TERM.season} ${TERM.academicYear} has passed (${term.swapDeadline.toISOString().slice(0, 10)})`);
  }
  const l1 = await LectureGroup.findOne({ termId: term._id, ...SCOPE, lectureGroupNum: 1 }).lean();
  if (!l1) throw new Error(`No ${SCOPE.major} semester ${SCOPE.semester} lecture group L1 in ${TERM.season} ${TERM.academicYear}`);
  const groupOf = {};
  for (const s of STUDENTS) {
    const group = await TutorialGroup.findOne({ lectureGroupId: l1._id, tutorialNum: s.tutorialNum, status: 'Published' }).lean();
    if (!group) throw new Error(`L1/T${s.tutorialNum} of ${SCOPE.major} semester ${SCOPE.semester} is missing or not published`);
    groupOf[s.key] = group;
  }

  // 2. the students (create() hashes the password in pre('save'))
  const coordinator = await User.findOne({ role: 'coordinator' }).lean();
  if (!coordinator) throw new Error('No coordinator account: run npm run seed:evaluation first');
  const userOf = {};
  for (const { key, tutorialNum, ...data } of STUDENTS) {
    const existing = await User.findOne({ gucEmail: data.gucEmail });
    if (existing) {
      // keep them in the major and semester of the groups they are put in
      existing.major = SCOPE.major;
      existing.currentSemester = SCOPE.semester;
      userOf[key] = await existing.save();
      continue;
    }
    userOf[key] = await User.create({
        ...data,
        major: SCOPE.major,
        currentSemester: SCOPE.semester,
        academicStanding: 'good_standing',
        gpa: 2.0,
        role: 'student',
        studentType: 'normal',
        faculty: 'MET',
        password: PASSWORD,
        isActive: true,
      });
  }

  // 3. a clean start: no swap requests, each student in their own group (the coordinator's
  //    "Assign students" path, so schedules, slots and seats stay right)
  const deleted = await SwapRequest.deleteMany({ student: { $in: Object.values(userOf).map((u) => u._id) } });
  console.log(`deleted  ${deleted.deletedCount} old swap request(s)`);
  for (const s of STUDENTS) {
    const result = await assignStudents(
      { termId: String(term._id), tutorialGroupId: String(groupOf[s.key]._id), studentIds: [String(userOf[s.key]._id)] },
      coordinator._id
    );
    console.log(`${result.students[0].outcome.padEnd(10)} ${s.gucEmail.padEnd(32)} ${result.group}`);
  }

  // 4. check they can swap with each other (exactly the same courses)
  const swap = await getMySwapGroups({ id: String(userOf.me._id), role: 'student' });
  const reachable = swap.groups.map((g) => g.group);
  console.log(`swap     dswap.me is in ${swap.currentGroup}; groups with exactly its courses: ${reachable.join(', ') || 'none'}`);
  if (!reachable.includes('L1/T2') || !reachable.includes('L1/T3')) {
    throw new Error('L1/T2 and L1/T3 must have exactly the same courses as L1/T1 for the paths to exist');
  }
  console.log(`password ${PASSWORD} for all three`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
