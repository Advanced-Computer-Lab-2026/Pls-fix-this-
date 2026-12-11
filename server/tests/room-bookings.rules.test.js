// Unit tests for the study-room booking rules (pure: no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRoomCode, allRooms, weekdayOf, daysBetween, dateBlockers, classInRoom, roomAvailability,
  memberBlockers, isUpcoming, reminderDue, termForInstant, describeSlot, MAX_BOOKINGS_PER_DAY,
} from '../src/modules/room-bookings/room-bookings.rules.js';

const period2 = { number: 2, startTime: '10:00', endTime: '11:30' };

describe('room-bookings rules: the rooms', () => {
  it('builds 180 rooms: 5 parts (C2, C5, C7, D3, D4) x 3 floors x 12 rooms', () => {
    const rooms = allRooms();
    assert.equal(rooms.length, 180);
    assert.equal(new Set(rooms.map((r) => r.code)).size, 180);
    assert.deepEqual(rooms[0], { code: 'C2.101', building: 'C', part: 'C2', floor: 1, number: 1 });
    assert.equal(rooms.at(-1).code, 'D4.312');
    assert.equal(rooms.filter((r) => r.building === 'D').length, 72);
  });

  it('accepts only real C and D room codes', () => {
    assert.deepEqual(parseRoomCode('c7.203'), { code: 'C7.203', building: 'C', part: 'C7', floor: 2, number: 3 });
    for (const bad of ['C1.101', 'C8.101', 'D2.101', 'C3.101', 'C4.101', 'C6.101', 'C5.113', 'C3.401', 'C3.100', 'H14', 'C7.BACH', '']) {
      assert.equal(parseRoomCode(bad), null, bad);
    }
  });
});

describe('room-bookings rules: days and periods', () => {
  it('knows the weekday of a date and counts days', () => {
    assert.equal(weekdayOf('2026-12-12'), 'Sat');
    assert.equal(weekdayOf('2026-12-18'), 'Fri');
    assert.equal(daysBetween('2026-12-07', '2026-12-14'), 7);
    assert.equal(daysBetween('2026-12-07', '2026-12-06'), -1);
  });

  it('refuses past days, more than 7 days ahead, Fridays, started periods and days without a term', () => {
    const now = new Date('2026-12-07T08:00:00Z');
    const term = { name: 'Winter' };
    const ok = { today: '2026-12-07', now, term };
    assert.deepEqual(dateBlockers({ ...ok, date: '2026-12-08', startsAt: new Date('2026-12-08T08:00:00Z') }), []);
    assert.match(dateBlockers({ ...ok, date: '2026-12-06', startsAt: new Date('2026-12-06T08:00:00Z') })[0], /passed/);
    assert.match(dateBlockers({ ...ok, date: '2026-12-15', startsAt: new Date('2026-12-15T08:00:00Z') })[0], /7 days/);
    assert.match(dateBlockers({ ...ok, date: '2026-12-07', startsAt: new Date('2026-12-07T06:15:00Z') })[0], /started/);
    assert.match(dateBlockers({ ...ok, date: '2026-12-11', startsAt: new Date('2026-12-11T08:00:00Z') })[0], /Fridays/);
    assert.match(dateBlockers({ ...ok, term: null, date: '2026-12-08', startsAt: new Date('2026-12-08T08:00:00Z') })[0], /No term/);
  });

  it('finds the teaching term of an instant', () => {
    const terms = [
      { name: 'A', teachingStartDate: '2026-09-01', teachingEndDate: '2026-12-31' },
      { name: 'B', teachingStartDate: '2027-02-01', teachingEndDate: '2027-05-31' },
    ];
    assert.equal(termForInstant(terms, '2026-12-08T08:00:00Z').name, 'A');
    assert.equal(termForInstant(terms, '2027-01-15T08:00:00Z'), null);
  });

  it('describes a slot for emails', () => {
    assert.equal(describeSlot({ date: '2026-12-13', period: 2, startTime: '10:00', endTime: '11:30' }), 'Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM)');
  });
});

describe('room-bookings rules: availability', () => {
  const classes = [{ room: 'C7.203', day: 'Sun', startTime: '10:00', endTime: '11:30', courseCode: 'CSEN 401', type: 'Tutorial', groupNumber: 7 }];

  it('a class in the room at an overlapping time makes it busy; other days and periods do not', () => {
    assert.equal(classInRoom(classes, 'C7.203', 'Sun', period2).courseCode, 'CSEN 401');
    assert.equal(classInRoom(classes, 'C7.203', 'Mon', period2), null);
    assert.equal(classInRoom(classes, 'C7.203', 'Sun', { startTime: '11:45', endTime: '13:15' }), null);
    assert.equal(classInRoom(classes, 'C7.204', 'Sun', period2), null);
  });

  it('marks each room free, class, booked or staff', () => {
    const rooms = ['C7.201', 'C7.202', 'C7.203', 'C7.204'].map((code) => ({ ...parseRoomCode(code), isStaffRoom: code === 'C7.201' }));
    const rows = roomAvailability({ rooms, classes, bookings: [{ room: 'C7.202' }], day: 'Sun', period: period2 });
    assert.deepEqual(rows.map((r) => r.status), ['staff', 'booked', 'class', 'free']);
    assert.equal(rows[2].reason, 'CSEN 401');
  });
});

describe('room-bookings rules: bookings', () => {
  it('blocks members busy in the period or at the daily limit, and groups that are too large', () => {
    const member = (over) => ({ studentId: '58-1001', fullName: 'Omar', bookingsThatPeriod: 0, bookingsThatDay: 0, ...over });
    assert.deepEqual(memberBlockers([member()]), []);
    assert.match(memberBlockers([member({ bookingsThatPeriod: 1, bookingsThatDay: 1 })])[0], /already has a room booked in this slot/);
    assert.match(memberBlockers([member({ bookingsThatDay: MAX_BOOKINGS_PER_DAY })])[0], /bookings on this day/);
    assert.match(memberBlockers(Array.from({ length: 9 }, () => member()))[0], /at most 8/);
  });

  it('a booking is upcoming while active and not started; the reminder is due within the hour, once', () => {
    const now = new Date('2026-12-08T07:30:00Z');
    const booking = { status: 'Booked', startsAt: new Date('2026-12-08T08:00:00Z') };
    assert.equal(isUpcoming(booking, now), true);
    assert.equal(isUpcoming({ ...booking, status: 'Cancelled' }, now), false);
    assert.equal(isUpcoming(booking, new Date('2026-12-08T08:00:00Z')), false);
    assert.equal(reminderDue(booking, now), true);
    assert.equal(reminderDue({ ...booking, reminderSentAt: now }, now), false);
    assert.equal(reminderDue(booking, new Date('2026-12-08T06:30:00Z')), false);
  });
});
