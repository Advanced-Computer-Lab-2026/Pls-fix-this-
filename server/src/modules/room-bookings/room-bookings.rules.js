// Rules: pure study-room booking rules. Plain input in, answer out; no database, no network.
//
// A student books an empty room in buildings C or D for one GUC period of one day, alone or with a
// group of classmates. A room is free when it is not a staff room, no lecture, tutorial or lab of the
// term meets there at that time, and nobody else booked it.

// --- The rooms --------------------------------------------------------------------------------

// Building -> its parts. Every part has 3 floors of 12 rooms: C2.101 ... C2.112, C2.201 ... C2.312
export const BUILDINGS = Object.freeze({
  C: ['C2', 'C5', 'C7'],
  D: ['D3', 'D4'],
});
export const FLOORS = 3;
export const ROOMS_PER_FLOOR = 12;
export const PARTS = Object.freeze(Object.values(BUILDINGS).flat());

// "C7.203" -> part C7, floor 2, room 3
export const ROOM_CODE_PATTERN = /^([CD]\d)\.([1-9])(\d{2})$/;

// { code, building, part, floor, number } for a real room code, or null
export function parseRoomCode(code) {
  const match = ROOM_CODE_PATTERN.exec(String(code ?? '').trim().toUpperCase());
  if (!match) return null;
  const [, part, floor, number] = match;
  const building = part[0];
  if (!BUILDINGS[building].includes(part)) return null;
  if (Number(floor) > FLOORS || Number(number) < 1 || Number(number) > ROOMS_PER_FLOOR) return null;
  return { code: `${part}.${floor}${number}`, building, part, floor: Number(floor), number: Number(number) };
}

// Every room of both buildings (5 parts x 3 floors x 12 rooms = 180), in building order
export function allRooms() {
  return PARTS.flatMap((part) =>
    Array.from({ length: FLOORS }, (_, f) =>
      Array.from({ length: ROOMS_PER_FLOOR }, (_, r) => parseRoomCode(`${part}.${f + 1}${String(r + 1).padStart(2, '0')}`))
    ).flat()
  );
}

// What the filters offer: only the buildings, parts and floors that have rooms, in building order.
// rooms: [{ building, part, floor }] -> [{ building, parts: [{ part, floors: [1, 2] }] }]
export function roomLayout(rooms) {
  return Object.entries(BUILDINGS)
    .map(([building, parts]) => ({
      building,
      parts: parts
        .map((part) => ({ part, floors: [...new Set(rooms.filter((r) => r.part === part).map((r) => r.floor))].sort((a, b) => a - b) }))
        .filter((p) => p.floors.length),
    }))
    .filter((b) => b.parts.length);
}

// --- Days and periods -------------------------------------------------------------------------

// GUC teaching days, in the order the slots use; Friday has no classes and no bookings
export const BOOKING_DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // Date.getUTCDay() order

export const MAX_DAYS_AHEAD = 7;
export const MAX_BOOKINGS_PER_DAY = 2;
export const MAX_GROUP_SIZE = 8; // the organizer and up to 7 classmates
export const REMINDER_BEFORE_MINUTES = 60;

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date) => Date.UTC(...date.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) / DAY_MS;

// "2026-12-13" -> "Sun"
export function weekdayOf(date) {
  return WEEKDAYS[new Date(dayNumber(date) * DAY_MS).getUTCDay()];
}

// "2026-12-07" plus 6 days -> "2026-12-13"
export function addDays(date, days) {
  return new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

// The longest range of days the administrator's booking list covers at once
export const MAX_LIST_DAYS = 31;

// Calendar days from one YYYY-MM-DD to another (negative when `to` is earlier)
export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

// "13:45" -> "1:45 PM" (what people read; the data keeps 24-hour times)
export function to12Hour(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

// "08:30" -> 510
export function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// periods: the GUC periods [{ number, startTime, endTime }] -> the one with this number, or null
export function periodOf(periods, number) {
  return periods.find((p) => p.number === Number(number)) ?? null;
}

// The term whose teaching dates include the instant, or null. terms: [{ teachingStartDate, teachingEndDate }]
export function termForInstant(terms, instant) {
  const at = new Date(instant).getTime();
  return terms.find((t) => new Date(t.teachingStartDate).getTime() <= at && at <= new Date(t.teachingEndDate).getTime()) ?? null;
}

// Why a date and period cannot be booked at all (any room): a list of messages, empty when it can.
// today: the Cairo date now (YYYY-MM-DD); startsAt: when the period starts; term: the teaching term or null
export function dateBlockers({ date, today, startsAt, now, term }) {
  const blockers = [];
  const ahead = daysBetween(today, date);
  if (ahead < 0) blockers.push('This day has already passed');
  else if (ahead > MAX_DAYS_AHEAD) blockers.push(`Rooms can be booked at most ${MAX_DAYS_AHEAD} days ahead`);
  else if (new Date(startsAt).getTime() <= new Date(now).getTime()) blockers.push('This slot has already started');
  if (!BOOKING_DAYS.includes(weekdayOf(date))) blockers.push('There are no bookings on Fridays');
  if (!term) blockers.push('No term is teaching on this day');
  return blockers;
}

// --- Availability -----------------------------------------------------------------------------

// The class (lecture, tutorial or lab) meeting in a room during the period on that weekday, or null.
// classes: the term's slots [{ room, day, startTime, endTime, courseCode, type, groupNumber }]
export function classInRoom(classes, room, day, period) {
  return classes.find((c) =>
    String(c.room).toUpperCase() === room &&
    c.day === day &&
    toMinutes(c.startTime) < toMinutes(period.endTime) &&
    toMinutes(period.startTime) < toMinutes(c.endTime)
  ) ?? null;
}

// One row per room: { code, building, part, floor, status, reason }
// status: free | class | booked | staff. bookings: active bookings of that date and period [{ room }]
export function roomAvailability({ rooms, classes, bookings, day, period }) {
  const booked = new Set(bookings.map((b) => b.room));
  return rooms.map((room) => {
    const base = { code: room.code, building: room.building, part: room.part, floor: room.floor };
    if (room.isStaffRoom) return { ...base, status: 'staff', reason: 'Staff room' };
    const lesson = classInRoom(classes, room.code, day, period);
    // Only the course code is shown (e.g. "CSEN 401")
    if (lesson) return { ...base, status: 'class', reason: lesson.courseCode || 'Class' };
    if (booked.has(room.code)) return { ...base, status: 'booked', reason: 'Booked by students' };
    return { ...base, status: 'free', reason: null };
  });
}

// --- Bookings ---------------------------------------------------------------------------------

// Why each group member cannot join, as messages; empty when everyone can.
// members: [{ studentId, fullName, bookingsThatPeriod, bookingsThatDay }]
export function memberBlockers(members) {
  const blockers = [];
  if (members.length > MAX_GROUP_SIZE) blockers.push(`A group can have at most ${MAX_GROUP_SIZE} students`);
  for (const m of members) {
    const who = `${m.fullName} (${m.studentId})`;
    if (m.bookingsThatPeriod > 0) blockers.push(`${who} already has a room booked in this slot`);
    else if (m.bookingsThatDay >= MAX_BOOKINGS_PER_DAY) blockers.push(`${who} already has ${MAX_BOOKINGS_PER_DAY} bookings on this day`);
  }
  return blockers;
}

// A booking can be cancelled (or left) while it is active and has not started
export function isUpcoming(booking, now) {
  return booking.status === 'Booked' && new Date(booking.startsAt).getTime() > new Date(now).getTime();
}

// The reminder is due once the period starts within REMINDER_BEFORE_MINUTES and none was sent
export function reminderDue(booking, now) {
  const minutesLeft = (new Date(booking.startsAt).getTime() - new Date(now).getTime()) / 60000;
  return booking.status === 'Booked' && !booking.reminderSentAt && minutesLeft > 0 && minutesLeft <= REMINDER_BEFORE_MINUTES;
}

// --- Messages ---------------------------------------------------------------------------------

const BRAND = 'Advisely';
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// "Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM)"
export function describeSlot({ date, period, startTime, endTime }) {
  const [y, m, d] = date.split('-').map(Number);
  const month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1];
  return `${weekdayOf(date)} ${d} ${month} ${y}, slot ${period} (${to12Hour(startTime)} - ${to12Hour(endTime)})`;
}

const groupLine = (members) => members.map((m) => `${m.fullName} (${m.studentId})`).join(', ');

function emailLayout(title, paragraphs) {
  const body = paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;">${escapeHtml(p)}</p>`)
    .join('\n                ');
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:8px;">
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 24px;font-size:20px;font-weight:bold;">${BRAND}</p>
                <p style="margin:0 0 16px;font-size:18px;font-weight:bold;">${escapeHtml(title)}</p>
                ${body}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function email(subject, title, paragraphs) {
  return { subject, text: `${title}\n\n${paragraphs.join('\n\n')}\n\n${BRAND}\n`, html: emailLayout(title, paragraphs) };
}

// The confirmation every member gets when the room is booked
export function bookingConfirmedEmail({ recipient, booking, organizer, members }) {
  const when = describeSlot(booking);
  return email(`Room ${booking.room} booked: ${when}`, 'Your study room is booked', [
    `Dear ${recipient.fullName} (${recipient.studentId}),`,
    `Room ${booking.room} is reserved for you on ${when}.`,
    members.length > 1 ? `Booked by ${organizer.fullName} (${organizer.studentId}) for: ${groupLine(members)}.` : 'You booked it for yourself.',
    'If you no longer need it, please cancel or leave the booking in the app so other students can use the room.',
  ]);
}

export function bookingCancelledEmail({ recipient, booking, reason }) {
  const when = describeSlot(booking);
  return email(`Room ${booking.room} booking cancelled: ${when}`, 'Your study room booking was cancelled', [
    `Dear ${recipient.fullName} (${recipient.studentId}),`,
    `The booking of room ${booking.room} on ${when} was cancelled.`,
    `Reason: ${reason}.`,
  ]);
}

export function bookingReminderEmail({ recipient, booking }) {
  const when = describeSlot(booking);
  return email(`Reminder: room ${booking.room} at ${to12Hour(booking.startTime)}`, 'Your study room starts soon', [
    `Dear ${recipient.fullName} (${recipient.studentId}),`,
    `Reminder: room ${booking.room} is booked for you on ${when}.`,
  ]);
}

export const notificationText = {
  confirmed: (booking) => ({ title: `Room ${booking.room} booked`, message: `Room ${booking.room} is reserved for you on ${describeSlot(booking)}.` }),
  cancelled: (booking, reason) => ({ title: `Room ${booking.room} booking cancelled`, message: `Your booking of ${booking.room} on ${describeSlot(booking)} was cancelled: ${reason}.` }),
  reminder: (booking) => ({ title: `Room ${booking.room} starts soon`, message: `Your booking of ${booking.room} starts at ${to12Hour(booking.startTime)} today.` }),
  left: (booking, member) => ({ title: `${member.fullName} left your room booking`, message: `${member.fullName} (${member.studentId}) left the booking of ${booking.room} on ${describeSlot(booking)}.` }),
};
