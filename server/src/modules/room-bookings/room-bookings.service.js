// Service: study-room bookings. Students find a room of buildings C and D that is empty during a GUC
// period (no class there and nobody booked it), book it for themselves or a group of classmates by
// their student IDs, and everyone in the group gets a confirmation email and notification.
// Classes come from the course-offerings service (the term's slots); terms from the academic-terms service.
import Room from './rooms.model.js';
import RoomBooking from './room-bookings.model.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
import { listTermSlots, GUC_SLOTS } from '../courseOfferings/courseOfferings.service.js';
import { findUserById, findStudents, findStudentByStudentId } from '../users/users.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { sendNotificationEmail } from '../../shared/services/email.service.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { cairoCalendarDate, startOfCairoDay } from '../../core/utils/cairoDate.js';
import {
  BOOKING_DAYS, MAX_DAYS_AHEAD, MAX_BOOKINGS_PER_DAY, MAX_GROUP_SIZE, REMINDER_BEFORE_MINUTES,
  weekdayOf, toMinutes, roomLayout, addDays, daysBetween, MAX_LIST_DAYS, periodOf, termForInstant, dateBlockers, classInRoom, roomAvailability,
  memberBlockers, isUpcoming, reminderDue,
  bookingConfirmedEmail, bookingCancelledEmail, bookingReminderEmail, notificationText,
} from './room-bookings.rules.js';

const STUDENT_FIELDS = 'fullName studentId gucEmail';
const MINUTE = 60 * 1000;

// --- Helpers ----------------------------------------------------------------------------------

// withEmail: the administrator's view also shows each student's GUC email (students never see others' emails)
const studentView = (u, withEmail = false) => ({ id: u._id, fullName: u.fullName, studentId: u.studentId, ...(withEmail && { gucEmail: u.gucEmail }) });

// The response shape of one booking (organizer and members populated)
function bookingView(booking, viewerId, now, { withEmails = false } = {}) {
  const organizerId = String(booking.organizer?._id ?? booking.organizer);
  const isOrganizer = viewerId != null && organizerId === String(viewerId);
  const upcoming = isUpcoming(booking, now);
  return {
    id: booking._id,
    room: booking.room,
    date: booking.date,
    day: weekdayOf(booking.date),
    period: booking.period,
    startTime: booking.startTime,
    endTime: booking.endTime,
    startsAt: booking.startsAt,
    status: booking.status,
    organizer: booking.organizer?.fullName ? studentView(booking.organizer, withEmails) : { id: organizerId },
    members: (booking.members ?? []).map((m) => (m?.fullName ? studentView(m, withEmails) : { id: m })),
    isOrganizer,
    canCancel: upcoming && isOrganizer,
    canLeave: upcoming && viewerId != null && !isOrganizer,
    cancelledAt: booking.cancelledAt ?? null,
    cancelReason: booking.cancelReason ?? null,
    createdAt: booking.createdAt,
  };
}

const populated = (query) => query.populate('organizer', STUDENT_FIELDS).populate('members', STUDENT_FIELDS);

// The period's instant, its teaching term, and why it cannot be booked (if it cannot)
async function resolvePeriod(date, periodNumber, now) {
  const period = periodOf(GUC_SLOTS, periodNumber);
  if (!period) throw new AppError(400, `slot (period) must be one of ${GUC_SLOTS.map((p) => p.number).join(', ')}`);
  const startsAt = new Date(startOfCairoDay(date).getTime() + toMinutes(period.startTime) * MINUTE);
  const term = termForInstant(await listTerms(), startsAt);
  const blockers = dateBlockers({ date, today: cairoCalendarDate(now), startsAt, now, term });
  return { period, startsAt, term, day: weekdayOf(date), blockers };
}

// Sends the in-app notification and the email to each member. A failure is logged and never thrown:
// the booking (or cancellation) is already saved. Returns how many emails went out.
async function tellMembers(members, { notification, email, key }) {
  let emailsSent = 0;
  await Promise.all(members.map(async (member) => {
    try {
      await notifyUser(member._id, notification);
    } catch (err) {
      console.error(`Room-booking notification for ${member.studentId} failed: ${err.message}`);
    }
    try {
      await sendNotificationEmail({
        to: member.gucEmail,
        ...email(member),
        tags: [{ name: 'category', value: 'room_booking' }],
        idempotencyKey: `${key}-${member._id}`,
      });
      emailsSent += 1;
    } catch (err) {
      console.error(`Room-booking email to ${member.studentId} failed: ${err.message}`);
    }
  }));
  return emailsSent;
}

// Cancels an active booking (only if still active: two cancellations cannot both happen) and tells
// every member, the student who cancelled it included (they get the cancellation email too). Returns the cancelled booking, or null if it was not active.
async function cancelAndTell(bookingId, { reason, cancelledBy = null }) {
  const booking = await RoomBooking.findOneAndUpdate(
    { _id: bookingId, status: 'Booked' },
    { status: 'Cancelled', cancelledAt: new Date(), cancelledBy, cancelReason: reason },
    { returnDocument: 'after' }
  ).lean();
  if (!booking) return null;
  const members = await findStudents({ _id: { $in: booking.members } });
  await tellMembers(members, {
    notification: notificationText.cancelled(booking, reason),
    email: (recipient) => bookingCancelledEmail({ recipient, booking, reason }),
    key: `room-booking-${booking._id}-cancelled`,
  });
  return booking;
}

// --- Booking screen ---------------------------------------------------------------------------

// What the booking screen needs before the first search: periods, days, the buildings, parts and
// floors that have rooms (so the filters never offer an empty choice), and the limits
export async function getOptions(now = new Date()) {
  const rooms = await Room.find().select('building part floor').lean();
  const today = cairoCalendarDate(now);
  const days = [];
  for (let i = 0; i <= MAX_DAYS_AHEAD; i++) {
    const [y, m, d] = today.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
    if (BOOKING_DAYS.includes(weekdayOf(date))) days.push({ date, day: weekdayOf(date) });
  }
  return {
    today,
    days,
    periods: GUC_SLOTS,
    buildings: roomLayout(rooms),
    limits: { maxDaysAhead: MAX_DAYS_AHEAD, maxBookingsPerDay: MAX_BOOKINGS_PER_DAY, maxGroupSize: MAX_GROUP_SIZE },
  };
}

// Every room (filtered by building / part / floor) and whether it is free in the period
export async function getAvailability(user, { date, period: periodNumber, building, part, floor }, now = new Date()) {
  const { period, term, day, blockers } = await resolvePeriod(date, periodNumber, now);
  const slot = { date, day, period: period.number, startTime: period.startTime, endTime: period.endTime };
  const mine = await RoomBooking.findOne({ members: user.id, date, period: period.number, status: 'Booked' }).select('room').lean();
  if (blockers.length) {
    return { ...slot, canBook: false, blockers, myBooking: mine?.room ?? null, summary: null, rooms: [] };
  }

  const filter = {};
  if (building) filter.building = building;
  if (part) filter.part = part;
  if (floor) filter.floor = Number(floor);
  const [rooms, classes, bookings] = await Promise.all([
    Room.find(filter).sort({ building: 1, part: 1, floor: 1, number: 1 }).lean(),
    listTermSlots(term._id),
    RoomBooking.find({ date, period: period.number, status: 'Booked' }).select('room').lean(),
  ]);
  const rows = roomAvailability({ rooms, classes, bookings, day, period });
  const summary = { free: 0, class: 0, booked: 0, staff: 0 };
  for (const r of rows) summary[r.status] += 1;
  return { ...slot, canBook: !mine, blockers: mine ? [`You already booked ${mine.room} in this slot`] : [], myBooking: mine?.room ?? null, summary, rooms: rows };
}

// Everything a booking needs, checked without saving anything: the day and period can be booked,
// the room is a free study room then, and every classmate is a real, active student who is free in
// that period and under the daily limit. Throws the same errors a booking would.
// -> { room, period, term, day, startsAt, organizer, members } (members: the organizer first)
// The students' help assistant calls it before asking the student to confirm a booking.
export async function checkBooking(user, { date, period: periodNumber, room: roomCode, memberIds = [] }, now = new Date()) {
  const organizer = await findUserById(user.id);
  if (!organizer) throw new NotFoundError('User not found');

  // 1. The day and period can be booked at all
  const { period, startsAt, term, day, blockers } = await resolvePeriod(date, periodNumber, now);
  if (blockers.length) throw new AppError(400, blockers.join('. '), blockers);

  // 2. The room exists, is not a staff room, and no class meets there then
  const room = await Room.findOne({ code: roomCode }).lean();
  if (!room) throw new NotFoundError(`Room ${roomCode} is not a bookable room of buildings C or D`);
  if (room.isStaffRoom) throw new ConflictError(`Room ${room.code} is a staff room and cannot be booked`);
  const lesson = classInRoom(await listTermSlots(term._id), room.code, day, period);
  if (lesson) throw new ConflictError(`Room ${room.code} has ${lesson.courseCode} ${lesson.type} ${lesson.groupNumber} in this slot`);

  // 3. The classmates are real, active students, listed once, without the organizer
  if (memberIds.includes(organizer.studentId)) throw new AppError(400, 'You are already in the booking: do not add your own student ID');
  const found = await Promise.all(memberIds.map((id) => findStudentByStudentId(id)));
  const unknown = memberIds.filter((id, i) => !found[i] || found[i].isActive === false);
  if (unknown.length) throw new AppError(400, `No active student has the ID ${unknown.join(', ')}`, unknown);
  const members = [organizer, ...found];

  // 4. Nobody in the group is busy in that period or past the daily limit
  const theirs = await RoomBooking.find({ members: { $in: members.map((m) => m._id) }, date, status: 'Booked' }).select('members period').lean();
  const counted = members.map((m) => {
    const own = theirs.filter((b) => b.members.some((id) => String(id) === String(m._id)));
    return { studentId: m.studentId, fullName: m.fullName, bookingsThatDay: own.length, bookingsThatPeriod: own.filter((b) => b.period === period.number).length };
  });
  const problems = memberBlockers(counted);
  if (problems.length) throw new ConflictError(problems.join('. '), problems);

  return { room, period, term, day, startsAt, organizer, members };
}

// Books a free room for the organizer and the classmates whose student IDs are given
export async function createBooking(user, input, now = new Date()) {
  const { room, period, term, startsAt, organizer, members } = await checkBooking(user, input, now);
  const { date } = input;

  // 5. Save. The unique indexes make the room (and each member) bookable once per period, even when
  // two requests arrive together; the loser gets a 409.
  let booking;
  try {
    booking = await RoomBooking.create({
      room: room.code, term: term._id, date, period: period.number, startTime: period.startTime, endTime: period.endTime,
      startsAt, organizer: organizer._id, members: members.map((m) => m._id),
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
    if (err.keyPattern?.room) throw new ConflictError(`Room ${room.code} was just booked by someone else. Please pick another room`);
    throw new ConflictError('Someone in the group was just booked into another room in this slot');
  }

  // 6. Confirmation to everyone in the group
  const plain = booking.toObject();
  const emailsSent = await tellMembers(members, {
    notification: notificationText.confirmed(plain),
    email: (recipient) => bookingConfirmedEmail({ recipient, booking: plain, organizer, members }),
    key: `room-booking-${booking._id}-confirmed`,
  });
  const saved = await populated(RoomBooking.findById(booking._id)).lean();
  return { booking: bookingView(saved, user.id, now), emailsSent };
}

// The student's bookings: upcoming (active, not started; soonest first) or past (ended or cancelled)
export async function listMyBookings(user, { scope = 'upcoming' } = {}, now = new Date()) {
  const upcoming = { status: 'Booked', startsAt: { $gt: now } };
  const filter = scope === 'past'
    ? { members: user.id, $or: [{ status: 'Cancelled' }, { startsAt: { $lte: now } }] }
    : { members: user.id, ...upcoming };
  const bookings = await populated(RoomBooking.find(filter).sort({ startsAt: scope === 'past' ? -1 : 1 }).limit(100)).lean();
  return bookings.map((b) => bookingView(b, user.id, now));
}

// Cancels a booking: its organizer, or an administrator (with an optional reason)
export async function cancelBooking(user, bookingId, { reason } = {}, now = new Date()) {
  const booking = await RoomBooking.findById(bookingId).lean();
  const isMember = booking?.members.some((id) => String(id) === user.id);
  if (!booking || (user.role === 'student' && !isMember)) throw new NotFoundError('Booking not found');
  if (user.role === 'student' && String(booking.organizer) !== user.id) {
    throw new ForbiddenError('Only the student who booked the room can cancel it; you can leave the booking instead');
  }
  if (!isUpcoming(booking, now)) throw new ConflictError('This booking was already cancelled or has started');

  const why = user.role === 'student'
    ? `cancelled by ${user.name}`
    : (reason?.trim() || 'cancelled by the administration');
  const cancelled = await cancelAndTell(booking._id, { reason: why, cancelledBy: user.id });
  if (!cancelled) throw new ConflictError('This booking was already cancelled');
  return bookingView(await populated(RoomBooking.findById(booking._id)).lean(), user.id, now);
}

// A group member (not the organizer) leaves the booking; the organizer is told
export async function leaveBooking(user, bookingId, now = new Date()) {
  const booking = await RoomBooking.findById(bookingId).lean();
  if (!booking?.members.some((id) => String(id) === user.id)) throw new NotFoundError('Booking not found');
  if (String(booking.organizer) === user.id) throw new AppError(400, 'You booked this room: cancel the booking instead of leaving it');
  if (!isUpcoming(booking, now)) throw new ConflictError('This booking was already cancelled or has started');

  const updated = await RoomBooking.findOneAndUpdate(
    { _id: booking._id, status: 'Booked' },
    { $pull: { members: booking.members.find((id) => String(id) === user.id) } },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) throw new ConflictError('This booking was already cancelled');

  const me = await findUserById(user.id);
  try {
    await notifyUser(booking.organizer, notificationText.left(booking, me));
  } catch (err) {
    console.error(`Room-booking notification failed: ${err.message}`);
  }
  return { left: true, bookingId: booking._id };
}

// --- Administration ---------------------------------------------------------------------------

const DEFAULT_PAGE_SIZE = 20;

// Administrator's list, with each student's email. Two ways:
//   scope 'past': every booking whose slot has started (or is over), newest first, a page at a time
//   otherwise: all bookings (any status) from one day to another, by day, slot then room; by default
//   today and the following 6 days, at most MAX_LIST_DAYS days at once
// -> { rows, pagination } (pagination is null for a range of days)
export async function listBookings({ scope, from, to, status, page, limit } = {}, now = new Date()) {
  const admin = (b) => bookingView(b, null, now, { withEmails: true });
  if (scope === 'past') {
    const filter = { startsAt: { $lte: now } };
    if (status) filter.status = status;
    const pageNumber = Number(page) || 1;
    const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
    const [bookings, total] = await Promise.all([
      populated(RoomBooking.find(filter).sort({ startsAt: -1, room: 1 }).skip((pageNumber - 1) * pageSize).limit(pageSize)).lean(),
      RoomBooking.countDocuments(filter),
    ]);
    return { rows: bookings.map(admin), pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) } };
  }

  const start = from ?? cairoCalendarDate(now);
  const end = to ?? addDays(start, 6);
  if (daysBetween(start, end) < 0) throw new AppError(400, 'The end of the range is before its start');
  if (daysBetween(start, end) >= MAX_LIST_DAYS) throw new AppError(400, `Choose a range of at most ${MAX_LIST_DAYS} days`);
  const filter = { date: { $gte: start, $lte: end } };
  if (status) filter.status = status;
  const bookings = await populated(RoomBooking.find(filter).sort({ date: 1, period: 1, room: 1 })).lean();
  return { rows: bookings.map(admin), pagination: null };
}

// The rooms, filtered, each with its number of upcoming bookings
export async function listRooms({ building, part, floor, isStaffRoom } = {}, now = new Date()) {
  const filter = {};
  if (building) filter.building = building;
  if (part) filter.part = part;
  if (floor) filter.floor = Number(floor);
  if (isStaffRoom !== undefined) filter.isStaffRoom = isStaffRoom === true || isStaffRoom === 'true';
  const [rooms, upcoming] = await Promise.all([
    Room.find(filter).sort({ building: 1, part: 1, floor: 1, number: 1 }).lean(),
    RoomBooking.aggregate([{ $match: { status: 'Booked', startsAt: { $gt: now } } }, { $group: { _id: '$room', count: { $sum: 1 } } }]),
  ]);
  const counts = new Map(upcoming.map((u) => [u._id, u.count]));
  return rooms.map((r) => ({
    code: r.code, building: r.building, part: r.part, floor: r.floor, number: r.number,
    isStaffRoom: r.isStaffRoom, upcomingBookings: counts.get(r.code) ?? 0,
  }));
}

// Marks a room as a staff room (never bookable) or as a study room again. Making it a staff room
// cancels its upcoming bookings, and their students are told.
export async function setStaffRoom(code, isStaffRoom, now = new Date()) {
  const room = await Room.findOneAndUpdate({ code }, { isStaffRoom }, { returnDocument: 'after' }).lean();
  if (!room) throw new NotFoundError(`Room ${code} not found`);
  let cancelledBookings = 0;
  if (isStaffRoom) {
    const bookings = await RoomBooking.find({ room: room.code, status: 'Booked', startsAt: { $gt: now } }).select('_id').lean();
    for (const b of bookings) {
      if (await cancelAndTell(b._id, { reason: `room ${room.code} became a staff room` })) cancelledBookings += 1;
    }
  }
  return { room: { code: room.code, building: room.building, part: room.part, floor: room.floor, number: room.number, isStaffRoom: room.isStaffRoom }, cancelledBookings };
}

// --- Scheduled job ----------------------------------------------------------------------------

// 1. Reminds each group about an hour before its period. 2. Cancels upcoming bookings that a class
// now uses (a lecture, tutorial or lab added to that room after the booking): the class comes first.
export async function runRoomBookingJob(now = new Date()) {
  let remindersSent = 0;
  const soon = await RoomBooking.find({
    status: 'Booked', reminderSentAt: null,
    startsAt: { $gt: now, $lte: new Date(now.getTime() + REMINDER_BEFORE_MINUTES * MINUTE) },
  }).lean();
  for (const booking of soon) {
    if (!reminderDue(booking, now)) continue;
    // Marked first, so two overlapping runs cannot both send it
    const claimed = await RoomBooking.updateOne({ _id: booking._id, reminderSentAt: null }, { reminderSentAt: now });
    if (!claimed.modifiedCount) continue;
    const members = await findStudents({ _id: { $in: booking.members } });
    await tellMembers(members, {
      notification: notificationText.reminder(booking),
      email: (recipient) => bookingReminderEmail({ recipient, booking }),
      key: `room-booking-${booking._id}-reminder`,
    });
    remindersSent += 1;
  }

  let cancelledForClasses = 0;
  const upcoming = await RoomBooking.find({ status: 'Booked', startsAt: { $gt: now } }).lean();
  const classesOf = new Map();
  for (const booking of upcoming) {
    const termKey = String(booking.term);
    if (!classesOf.has(termKey)) classesOf.set(termKey, await listTermSlots(booking.term).catch(() => []));
    const lesson = classInRoom(classesOf.get(termKey), booking.room, weekdayOf(booking.date), booking);
    if (!lesson) continue;
    const reason = `${lesson.courseCode} ${lesson.type} ${lesson.groupNumber} now meets in ${booking.room} at that time`;
    if (await cancelAndTell(booking._id, { reason })) cancelledForClasses += 1;
  }
  return { remindersSent, cancelledForClasses };
}

export async function roomBookingJob() {
  const { remindersSent, cancelledForClasses } = await runRoomBookingJob();
  if (remindersSent || cancelledForClasses) {
    console.log(`Room bookings: ${remindersSent} reminders sent, ${cancelledForClasses} bookings cancelled for classes`);
  }
}
