// API tests for study-room bookings: students book an empty room of buildings C and D for a GUC
// period, alone or with classmates by student ID; rooms with a class, staff rooms and booked rooms
// cannot be booked; everyone in the group gets a confirmation email. Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend, outbox, emailsTo, TEST_FROM_NOTIFY } from './helpers/emailFixtures.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import Room from '../src/modules/room-bookings/rooms.model.js';
import RoomBooking from '../src/modules/room-bookings/room-bookings.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { allRooms, weekdayOf } from '../src/modules/room-bookings/room-bookings.rules.js';
import { runRoomBookingJob } from '../src/modules/room-bookings/room-bookings.service.js';
import { cairoCalendarDate } from '../src/core/utils/cairoDate.js';
import mongoose from 'mongoose';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/room-bookings';
const DAY = 24 * 60 * 60 * 1000;

const users = {};
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

// The first day from tomorrow that is not a Friday (bookable), as YYYY-MM-DD, and its weekday
const today = cairoCalendarDate(new Date());
const plusDays = (n) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const DATE = [1, 2].map(plusDays).find((d) => weekdayOf(d) !== 'Fri');
const DAY_NAME = weekdayOf(DATE);
const FRIDAY = [1, 2, 3, 4, 5, 6, 7].map(plusDays).find((d) => weekdayOf(d) === 'Fri');

// 409/400 answers that list their reasons carry `details` too
function assertErrorWithDetails(res, status, message) {
  assert.equal(res.status, status, res.text);
  assert.match(res.body.message, message);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  const now = Date.now();
  const term = await AcademicTerm.create({
    academicYear: '2026/2027', season: 'Winter',
    startDate: new Date(now - 60 * DAY), endDate: new Date(now + 60 * DAY),
    teachingStartDate: new Date(now - 50 * DAY), teachingEndDate: new Date(now + 50 * DAY),
    registrationStartDate: new Date(now - 70 * DAY), registrationEndDate: new Date(now - 65 * DAY),
    advisingDeadline: new Date(now - 64 * DAY), swapDeadline: new Date(now - 64 * DAY),
  });
  const course = await Course.create({
    code: 'CSEN 401', name: 'Computer Programming Lab', major: 'CSEN', lectureHours: 2, tutorialHours: 2, labHours: 0,
    creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'],
  });
  // CSEN 401 Tutorial 7 meets in C7.203 in period 2 on the booking day
  await Slot.create({
    offering: new mongoose.Types.ObjectId(), term: term._id, course: course._id, type: 'Tutorial', groupNumber: 7,
    lectureGroup: 1, day: DAY_NAME, startTime: '10:00', endTime: '11:30', room: 'C7.203', maxCapacity: 25,
  });
  await Room.insertMany(allRooms().map((r) => ({ ...r, isStaffRoom: r.code === 'C7.212' })));

  users.omar = await createUser('student', { fullName: 'Omar Hassan', studentId: '58-1001' });
  users.mona = await createUser('student', { fullName: 'Mona Adel', studentId: '58-1002', studentType: 'advising' });
  users.ali = await createUser('student', { fullName: 'Ali Samir', studentId: '58-1003' });
  users.sara = await createUser('student', { fullName: 'Sara Nabil', studentId: '58-1004' });
  users.inactive = await createUser('student', { studentId: '58-1009', isActive: false });
  users.admin = await createUser('administrator');
  users.advisor = await createUser('advisor');
  for (const who of ['omar', 'mona', 'ali', 'sara', 'admin', 'advisor']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('room bookings: finding an empty room', () => {
  it('lists the bookable days (no Fridays) and the five GUC periods', SLOW, async () => {
    const res = await api().get(`${URL}/options`).set(as('omar'));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.periods.length, 5);
    assert.ok(res.body.data.days.every((d) => d.day !== 'Fri'));
    assert.ok(res.body.data.days.some((d) => d.date === DATE));
    // Only parts and floors that have rooms (the test has every room of C2, C5, C7, D3, D4)
    assert.deepEqual(res.body.data.buildings.map((b) => b.building), ['C', 'D']);
    assert.deepEqual(res.body.data.buildings[0].parts[0], { part: 'C2', floors: [1, 2, 3] });
  });

  it('shows a room with a tutorial as taken, a staff room as staff, and the rest of C7 floor 2 as free', SLOW, async () => {
    const res = await api().get(`${URL}/availability`).query({ date: DATE, period: 2, part: 'C7', floor: 2 }).set(as('omar'));
    assert.equal(res.status, 200, res.text);
    const { data } = res.body;
    assert.equal(data.canBook, true);
    assert.equal(data.rooms.length, 12);
    const byCode = Object.fromEntries(data.rooms.map((r) => [r.code, r]));
    assert.equal(byCode['C7.203'].status, 'class');
    assert.equal(byCode['C7.203'].reason, 'CSEN 401');
    assert.equal(byCode['C7.212'].status, 'staff');
    assert.equal(byCode['C7.201'].status, 'free');
    assert.deepEqual(data.summary, { free: 10, class: 1, booked: 0, staff: 1 });

    // The same room in another period is free
    const other = await api().get(`${URL}/availability`).query({ date: DATE, period: 3, part: 'C7', floor: 2 }).set(as('omar'));
    assert.equal(other.body.data.rooms.find((r) => r.code === 'C7.203').status, 'free');
  });

  it('cannot book a Friday', SLOW, async () => {
    const res = await api().get(`${URL}/availability`).query({ date: FRIDAY, period: 2 }).set(as('omar'));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.canBook, false);
    assert.ok(res.body.data.blockers.some((b) => /Fridays/.test(b)));
  });

  it('is for students only', SLOW, async () => {
    assertError(await api().get(`${URL}/availability`).query({ date: DATE, period: 2 }).set(as('advisor')), 403);
    assertError(await api().get(`${URL}/availability`).query({ date: DATE, period: 2 }), 401);
  });
});

describe('room bookings: booking', () => {
  let bookingId;

  it('refuses a room with a class, a staff room and a room outside C and D', SLOW, async () => {
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C7.203' }), 409, /CSEN 401 Tutorial 7/);
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C7.212' }), 409, /staff room/);
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C9.101' }), 404);
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 9, room: 'C7.201' }), 400);
  });

  it('refuses unknown or inactive classmates, and the organizer\'s own ID', SLOW, async () => {
    assertErrorWithDetails(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C7.201', memberIds: ['58-1002', '58-7777', '58-1009'] }), 400, /58-7777, 58-1009/);
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C7.201', memberIds: ['58-1001'] }), 400, /your own student ID/);
    assertError(await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'C7.201', memberIds: ['58-1002', '58-1002'] }), 400, /listed twice/);
    assert.equal(await RoomBooking.countDocuments(), 0);
  });

  it('books a free room for a group and emails everyone a confirmation', SLOW, async () => {
    outbox.length = 0;
    const res = await api().post(URL).set(as('omar')).send({ date: DATE, period: 2, room: 'c7.201', memberIds: ['58-1002', '58-1003'] });
    assert.equal(res.status, 201, res.text);
    const { booking, emailsSent } = res.body.data;
    bookingId = booking.id;
    assert.equal(booking.room, 'C7.201');
    assert.equal(booking.startTime, '10:00');
    assert.equal(booking.organizer.studentId, '58-1001');
    assert.deepEqual(booking.members.map((m) => m.studentId), ['58-1001', '58-1002', '58-1003']);
    assert.equal(booking.canCancel, true);
    assert.equal(emailsSent, 3);

    for (const who of ['omar', 'mona', 'ali']) {
      const [mail] = emailsTo(users[who].gucEmail);
      assert.ok(mail, `${who} got no email`);
      assert.equal(mail.from, TEST_FROM_NOTIFY);
      assert.match(mail.subject, /Room C7\.201 booked/);
      assert.match(mail.text, new RegExp(users[who].studentId));
      assert.equal(await Notification.countDocuments({ user: users[who]._id, title: 'Room C7.201 booked' }), 1);
    }
  });

  it('the room is now unavailable to everyone else in that period', SLOW, async () => {
    const res = await api().get(`${URL}/availability`).query({ date: DATE, period: 2, part: 'C7', floor: 2 }).set(as('sara'));
    assert.equal(res.body.data.rooms.find((r) => r.code === 'C7.201').status, 'booked');
    assertError(await api().post(URL).set(as('sara')).send({ date: DATE, period: 2, room: 'C7.201' }), 409, /just booked/);
  });

  it('a group member cannot be booked twice in the same period', SLOW, async () => {
    assertErrorWithDetails(await api().post(URL).set(as('sara')).send({ date: DATE, period: 2, room: 'C7.202', memberIds: ['58-1003'] }), 409, /Ali Samir \(58-1003\) already has a room booked/);
    const mine = await api().get(`${URL}/availability`).query({ date: DATE, period: 2 }).set(as('mona'));
    assert.equal(mine.body.data.canBook, false);
    assert.equal(mine.body.data.myBooking, 'C7.201');
  });

  it('two students booking the same room at once: exactly one gets it', SLOW, async () => {
    const [a, b] = await Promise.all([
      api().post(URL).set(as('sara')).send({ date: DATE, period: 4, room: 'D4.105' }),
      api().post(URL).set(as('mona')).send({ date: DATE, period: 4, room: 'D4.105' }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
    assert.equal(await RoomBooking.countDocuments({ room: 'D4.105', status: 'Booked' }), 1);
  });

  it('lists my upcoming bookings', SLOW, async () => {
    const res = await api().get(`${URL}/mine`).set(as('ali'));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((b) => b.room), ['C7.201']);
    assert.equal(res.body.data[0].canLeave, true);
    assert.equal(res.body.data[0].canCancel, false);
  });

  it('a member leaves; only the organizer can cancel, and the room is free again', SLOW, async () => {
    const left = await api().patch(`${URL}/${bookingId}/leave`).set(as('ali'));
    assert.equal(left.status, 200, left.text);
    assert.equal((await api().get(`${URL}/mine`).set(as('ali'))).body.data.length, 0);
    assert.equal(await Notification.countDocuments({ user: users.omar._id, title: /left your room booking/ }), 1);

    assertError(await api().patch(`${URL}/${bookingId}/cancel`).set(as('mona')), 403, /Only the student who booked/);
    assertError(await api().patch(`${URL}/${bookingId}/leave`).set(as('omar')), 400, /cancel the booking/);

    outbox.length = 0;
    const res = await api().patch(`${URL}/${bookingId}/cancel`).set(as('omar'));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.status, 'Cancelled');
    assert.equal(emailsTo(users.mona.gucEmail).length, 1); // the other member is told
    assert.equal(emailsTo(users.omar.gucEmail).length, 1); // and so is the organizer who cancelled it
    assert.match(emailsTo(users.omar.gucEmail)[0].subject, /booking cancelled/);

    const again = await api().get(`${URL}/availability`).query({ date: DATE, period: 2, part: 'C7', floor: 2 }).set(as('sara'));
    assert.equal(again.body.data.rooms.find((r) => r.code === 'C7.201').status, 'free');
    assertError(await api().patch(`${URL}/${bookingId}/cancel`).set(as('omar')), 409);
  });

  it('allows at most two bookings per student per day', SLOW, async () => {
    // Sara already has D4.105 in period 4 or Mona does; Ali books two, then a third is refused
    assert.equal((await api().post(URL).set(as('ali')).send({ date: DATE, period: 1, room: 'C2.101' })).status, 201);
    assert.equal((await api().post(URL).set(as('ali')).send({ date: DATE, period: 3, room: 'C2.101' })).status, 201);
    assertErrorWithDetails(await api().post(URL).set(as('ali')).send({ date: DATE, period: 5, room: 'C2.101' }), 409, /already has 2 bookings on this day/);
  });
});

describe('room bookings: administration and the scheduled job', () => {
  it('marking a room as a staff room cancels its upcoming bookings', SLOW, async () => {
    const res = await api().patch(`${URL}/rooms/C2.101`).set(as('admin')).send({ isStaffRoom: true });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.cancelledBookings, 2);
    assert.equal(await Notification.countDocuments({ user: users.ali._id, title: 'Room C2.101 booking cancelled' }), 2);
    assertError(await api().patch(`${URL}/rooms/C2.101`).set(as('omar')).send({ isStaffRoom: false }), 403);
    await api().patch(`${URL}/rooms/C2.101`).set(as('admin')).send({ isStaffRoom: false });
  });

  it('lists the day\'s bookings and the rooms for the administrator', SLOW, async () => {
    const day = await api().get(URL).query({ from: DATE, to: DATE }).set(as('admin'));
    assert.equal(day.status, 200);
    assert.ok(day.body.data.length >= 4);
    assert.ok(day.body.data.every((b) => b.date === DATE));
    // The administrator sees each student's ID and email
    assert.match(day.body.data[0].organizer.studentId, /^58-/);
    assert.match(day.body.data[0].members[0].gucEmail, /@student.guc.edu.eg$/);
    // By default: today and the next 6 days, which include tomorrow's bookings
    const week = await api().get(URL).set(as('admin'));
    assert.ok(week.body.data.length >= 4);
    assertError(await api().get(URL).query({ from: DATE, to: today }).set(as('admin')), 400, /before its start/);
    // Students never see their classmates' emails
    const mine = await api().get(`${URL}/mine`).set(as('sara'));
    assert.ok(mine.body.data.every((b) => b.members.every((m) => m.gucEmail === undefined)));
    const rooms = await api().get(`${URL}/rooms`).query({ part: 'D3' }).set(as('admin'));
    assert.equal(rooms.body.data.length, 36);
  });

  it('cancels a booking when a class is later put in its room, and reminds groups an hour before', SLOW, async () => {
    const booked = await api().post(URL).set(as('sara')).send({ date: DATE, period: 5, room: 'C5.110' });
    assert.equal(booked.status, 201, booked.text);
    const booking = await RoomBooking.findById(booked.body.data.booking.id);

    // An hour before the period: the reminder goes out once
    const justBefore = new Date(booking.startsAt.getTime() - 30 * 60 * 1000);
    outbox.length = 0;
    assert.equal((await runRoomBookingJob(justBefore)).remindersSent >= 1, true);
    assert.equal(emailsTo(users.sara.gucEmail).filter((m) => /Reminder/.test(m.subject)).length, 1);
    assert.equal((await runRoomBookingJob(justBefore)).remindersSent, 0);

    // A lab is added to that room and period: the booking gives way
    const term = await AcademicTerm.findOne();
    const course = await Course.findOne();
    await Slot.create({
      offering: new mongoose.Types.ObjectId(), term: term._id, course: course._id, type: 'Lab', groupNumber: 2,
      lectureGroup: 1, day: DAY_NAME, startTime: '15:45', endTime: '17:15', room: 'C5.110', maxCapacity: 20,
    });
    const { cancelledForClasses } = await runRoomBookingJob(new Date());
    assert.equal(cancelledForClasses, 1);
    const after = await RoomBooking.findById(booking._id).lean();
    assert.equal(after.status, 'Cancelled');
    assert.match(after.cancelReason, /CSEN 401 Lab 2/);

    // Past bookings, a page at a time: one that has started shows up, newest first
    await RoomBooking.updateOne({ _id: booking._id }, { startsAt: new Date(Date.now() - 60 * 60 * 1000) });
    const past = await api().get(URL).query({ scope: 'past', limit: 5 }).set(as('admin'));
    assert.equal(past.status, 200, past.text);
    assert.equal(past.body.data[0].id, String(booking._id));
    assert.equal(past.body.pagination.page, 1);
    assert.equal(past.body.pagination.total, 1);
  });
});
