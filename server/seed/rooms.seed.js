// Seed: the study rooms students can book, and one normal student to try it with.
//
// Rooms: 8 in every part of buildings C (C2, C5, C7) and D (D3, D4), 40 in all. Room codes follow the
// real layout (part, floor, room: C7.303 is part C7, floor 3, room 3); an administrator can mark any
// of them as a staff room.
//   - C5, C7 and D4: the rooms with the most tutorials and labs in the seeded Winter term, so many
//     rooms show as taken by a class (the course code) in the busy slots.
//   - C2 and D3 have no classes, so their rooms are free in every slot; C2.102 and D3.102 are staff
//     rooms, to show that a staff room is never offered.
//
// Student: Clara Emad (58-1190, clara.tanaghy@student.guc.edu.eg), a normal CSEN student. Her password
// is the same as the other seeded accounts: it is copied (already hashed) from a seeded student, so
// no password is written here. Run after seed:all.
//
// Safe to run again: missing rooms are added (a room that exists keeps its staff-room flag, except the
// two example staff rooms, which are set again), rooms not in the list (e.g. from earlier versions of
// this seed) are removed, and Clara's account is created once.
// Run from server/:  node seed/rooms.seed.js   (or npm run seed:rooms)
import dotenv from 'dotenv';
dotenv.config();
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Room from '../src/modules/room-bookings/rooms.model.js';
import User from '../src/modules/users/user.model.js';
import { PARTS, parseRoomCode } from '../src/modules/room-bookings/room-bookings.rules.js';

// Rooms 1-4 of floors 1 and 2, except in the parts that have classes: there, their busiest rooms
const DEFAULT_NUMBERS = ['101', '102', '103', '104', '201', '202', '203', '204'];
const BUSIEST_NUMBERS = {
  C5: ['101', '103', '104', '108', '105', '109', '110', '112'],
  C7: ['303', '309', '310', '111', '101', '102', '104', '106'],
  D4: ['204', '207', '209', '203', '210', '201', '202', '205'],
};
const ROOMS = PARTS.flatMap((part) => (BUSIEST_NUMBERS[part] ?? DEFAULT_NUMBERS).map((n) => parseRoomCode(`${part}.${n}`)));
const STAFF_ROOMS = new Set(['C2.102', 'D3.102']);

const CLARA = {
  role: 'student',
  fullName: 'Clara Emad',
  gucEmail: 'clara.tanaghy@student.guc.edu.eg',
  studentId: '58-1190',
  studentType: 'normal',
  faculty: 'MET',
  major: 'CSEN',
  currentSemester: 5,
  academicStanding: 'good_standing',
  isActive: true,
};
// Any seeded account whose password the new one copies (the first that exists)
const PASSWORD_FROM = ['student@student.guc.edu.eg', 'test.advising@student.guc.edu.eg'];

async function seedRooms() {
  const result = await Room.bulkWrite(ROOMS.map((room) => ({
    updateOne: {
      filter: { code: room.code },
      // The two example staff rooms are always staff rooms; every other room keeps the admin's choice
      update: STAFF_ROOMS.has(room.code)
        ? { $setOnInsert: room, $set: { isStaffRoom: true } }
        : { $setOnInsert: { ...room, isStaffRoom: false } },
      upsert: true,
    },
  })));
  const removed = await Room.deleteMany({ code: { $nin: ROOMS.map((r) => r.code) } });
  const [total, staff] = await Promise.all([Room.countDocuments(), Room.countDocuments({ isStaffRoom: true })]);
  console.log(`Rooms: ${result.upsertedCount} added, ${removed.deletedCount} removed, ${total} in all (${staff} staff rooms)`);
}

async function seedClara() {
  if (await User.exists({ gucEmail: CLARA.gucEmail })) {
    console.log(`Clara Emad (${CLARA.studentId}) already exists`);
    return;
  }
  const source = await User.findOne({ gucEmail: { $in: PASSWORD_FROM } }).select('+password').lean();
  if (!source) throw new Error('No seeded account to copy the password from: run npm run seed:all first');
  // Inserted directly so the copied hash is kept as it is (the model's save hook would hash it again)
  await User.collection.insertOne({ ...CLARA, password: source.password, createdAt: new Date(), updatedAt: new Date() });
  console.log(`Clara Emad (${CLARA.studentId}, ${CLARA.gucEmail}) added as a normal student`);
}

await connectDB();
try {
  await seedRooms();
  await seedClara();
} finally {
  await mongoose.disconnect();
}
