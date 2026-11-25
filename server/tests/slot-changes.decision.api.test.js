// API tests for reqs 47-48, run against Timeplex_test: an Advisor or Coordinator compares a
// slot-change request's slot with the alternatives, then approves one (the slot and the seats move
// together, in one transaction) or rejects the request.
//
// The week used by every test: the advising student has CSEN 401 Tutorial 1 (Sun 10:00) and
// MATH 103 Lecture 1 (Mon 08:15), and asked to change the tutorial. The alternatives are
//   Tutorial 2  Tue 10:00  20 seats left  -> fits
//   Tutorial 3  Mon 08:15  clashes with MATH 103
//   Tutorial 4  Wed 10:00  full
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import { SlotChangeRequest } from '../src/modules/slot-changes/slot-changes.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;
const newId = () => String(new mongoose.Types.ObjectId());

const tokens = {};
const slots = {};
let student;
let schedule;
let term;
let advisorId;

const as = (token, method, url) => api()[method](url).set('Authorization', `Bearer ${token}`);
const decide = (id, body, token = tokens.coordinator) => as(token, 'patch', `/api/slot-change-requests/${id}/decision`).send(body);
const alternatives = (id, token = tokens.coordinator) => as(token, 'get', `/api/slot-change-requests/${id}/alternatives`);
const seatsOf = async (slot) => (await Slot.findById(slot._id).lean()).assignedCount;
const scheduleSlotIds = async () => (await ScheduleSlot.find({ scheduleId: schedule._id }).lean()).map((r) => String(r.slotId)).sort();

async function addSlot(offering, course, type, groupNumber, day, startTime, endTime, { maxCapacity = 25, assignedCount = 5 } = {}) {
  return Slot.create({
    offering: offering._id, term: term._id, course: course._id, type, groupNumber,
    ...(type === 'Lecture' ? {} : { lectureGroup: 1 }),
    day, startTime, endTime, room: `R${groupNumber}`, maxCapacity, assignedCount,
  });
}

// A pending request for one of the student's slots
async function addRequest(slot, componentType = 'Tutorial') {
  assertTestDb();
  return SlotChangeRequest.create({
    student: student._id, scheduleId: schedule._id, termId: term._id, courseId: slot.course,
    componentType, currentSlotId: slot._id, preferenceNote: 'Any other day please',
  });
}

describe('Slot-change requests: compare (req 47) and decide (req 48)', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    const admin = await createUser('administrator');
    const advisor = await createUser('advisor');
    advisorId = advisor._id;
    const otherAdvisor = await createUser('advisor');
    const coordinator = await createUser('coordinator');
    student = await createUser('student', { studentType: 'advising', advisorId: advisor._id });
    tokens.advisor = (await login(advisor)).accessToken;
    tokens.otherAdvisor = (await login(otherAdvisor)).accessToken;
    tokens.coordinator = (await login(coordinator)).accessToken;
    tokens.student = (await login(student)).accessToken;

    const start = new Date(Date.now() - 10 * DAY);
    const end = new Date(Date.now() + 80 * DAY);
    term = await AcademicTerm.create({
      academicYear: '2026/2027', season: 'Winter', startDate: start, endDate: end, teachingStartDate: start, teachingEndDate: end,
      registrationStartDate: start, registrationEndDate: end, advisingDeadline: end, swapDeadline: end,
    });
    const common = { creditHours: 4, courseType: 'core', faculty: 'MET', recommendedFor: [{ major: 'CSEN', semester: 5 }], offeringSeasons: ['Winter'] };
    const csen = await Course.create({ code: 'CSEN 401', name: 'Programming', lectureHours: 2, tutorialHours: 2, ...common });
    const math = await Course.create({ code: 'MATH 103', name: 'Calculus', lectureHours: 4, ...common });
    const offer = (course) =>
      CourseOffering.create({ course: course._id, term: term._id, eligibleGroups: [{ major: 'CSEN', semester: 5 }], status: 'published', createdBy: admin._id });
    const csenOffering = await offer(csen);
    const mathOffering = await offer(math);

    slots.current = await addSlot(csenOffering, csen, 'Tutorial', 1, 'Sun', '10:00', '11:30');
    slots.fits = await addSlot(csenOffering, csen, 'Tutorial', 2, 'Tue', '10:00', '11:30');
    slots.clash = await addSlot(csenOffering, csen, 'Tutorial', 3, 'Mon', '08:15', '09:45');
    slots.full = await addSlot(csenOffering, csen, 'Tutorial', 4, 'Wed', '10:00', '11:30', { maxCapacity: 10, assignedCount: 10 });
    slots.math = await addSlot(mathOffering, math, 'Lecture', 1, 'Mon', '08:15', '09:45');

    schedule = await Schedule.create({ student: student._id, termId: term._id, studentType: 'advising', status: 'Ready for Student Review' });
    await ScheduleSlot.insertMany([slots.current, slots.math].map((s) => ({ scheduleId: schedule._id, slotId: s._id })));
  });

  after(async () => {
    await dropTestDb();
  });

  it('only staff who may see the request can compare and decide', async () => {
    const request = await addRequest(slots.current);
    assertError(await api().get(`/api/slot-change-requests/${request._id}/alternatives`), 401);
    assertError(await alternatives(request._id, tokens.student), 403);
    assertError(await alternatives(request._id, tokens.otherAdvisor), 403, /not one of your advising students/);
    assertError(await decide(request._id, { decision: 'Rejected' }, tokens.otherAdvisor), 403);
    assertError(await alternatives(newId()), 404, 'Slot-change request not found');
    assertError(await decide('abc', { decision: 'Rejected' }), 400);
    await SlotChangeRequest.deleteOne({ _id: request._id });
  });

  it('req 47: lists the alternatives, usable first, with seats and clashes', async () => {
    const request = await addRequest(slots.current);
    const res = await alternatives(request._id, tokens.advisor);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.current.groupNumber, 1);
    assert.deepEqual(res.body.alternatives.map((a) => a.groupNumber), [2, 3, 4]);
    const [fits, clash, full] = res.body.alternatives;
    assert.equal(fits.usable, true);
    assert.equal(fits.remainingCapacity, 20);
    assert.match(clash.clashes[0], /MATH 103 Lecture 1/);
    assert.equal(full.full, true);
    assert.deepEqual(res.body.summary, { alternatives: 3, usable: 1, full: 1, clashing: 1 });
    await SlotChangeRequest.deleteOne({ _id: request._id });
  });

  it('req 48: refuses a missing, wrong, full or clashing replacement and changes nothing', async () => {
    const request = await addRequest(slots.current);
    assertError(await decide(request._id, { decision: 'Approved' }), 400, 'Choose the replacement slot to approve');
    assertError(await decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.math._id) }), 400, /same course and type/);
    assertError(await decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.full._id) }), 409, /is full/);
    assertError(await decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.clash._id) }), 409, /overlaps MATH 103/);

    assert.equal((await SlotChangeRequest.findById(request._id).lean()).status, 'Pending');
    assert.deepEqual(await scheduleSlotIds(), [String(slots.current._id), String(slots.math._id)].sort());
    assert.equal(await seatsOf(slots.fits), 5);
    await SlotChangeRequest.deleteOne({ _id: request._id });
  });

  it('req 48: rejecting records the answer and tells the student, without touching the schedule', async () => {
    const request = await addRequest(slots.current);
    const res = await decide(request._id, { decision: 'Rejected', responseNote: 'Tuesday groups are full' }, tokens.advisor);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.request.status, 'Rejected');
    assert.equal(res.body.request.response.note, 'Tuesday groups are full');
    assert.deepEqual(await scheduleSlotIds(), [String(slots.current._id), String(slots.math._id)].sort());

    const note = await Notification.findOne({ user: student._id, title: 'Slot change rejected' }).lean();
    assert.ok(note, 'the student was not notified');
    assert.match(note.message, /Tuesday groups are full/);

    // An answered request can't be answered again
    assertError(await decide(request._id, { decision: 'Rejected' }), 409, /only a pending request/);
  });

  it('req 48: approving moves the slot and the seats together; the schedule stays Ready for Student Review', async () => {
    const request = await addRequest(slots.current);
    const before = { current: await seatsOf(slots.current), fits: await seatsOf(slots.fits) };

    const res = await decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.fits._id), responseNote: 'Moved to Tuesday' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.request.status, 'Approved');
    assert.equal(res.body.request.response.approvedSlot.groupNumber, 2);

    assert.deepEqual(await scheduleSlotIds(), [String(slots.fits._id), String(slots.math._id)].sort());
    assert.equal(await seatsOf(slots.current), before.current - 1);
    assert.equal(await seatsOf(slots.fits), before.fits + 1);
    assert.equal((await Schedule.findById(schedule._id).lean()).status, 'Ready for Student Review');
    assert.ok(await Notification.exists({ user: student._id, title: 'Slot change approved' }));
  });

  it('req 48: two answers at the same moment: only the first goes through', async () => {
    // The student now has Tutorial 2; they ask to change it, and two staff answer at once
    const request = await addRequest(slots.fits);
    const seats = { fits: await seatsOf(slots.fits), current: await seatsOf(slots.current) };
    const results = await Promise.all([
      decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.current._id) }),
      decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.current._id) }, tokens.advisor),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    // The slot and the seats moved exactly once
    assert.deepEqual(await scheduleSlotIds(), [String(slots.current._id), String(slots.math._id)].sort());
    assert.equal(await seatsOf(slots.fits), seats.fits - 1);
    assert.equal(await seatsOf(slots.current), seats.current + 1);
  });

  it('req 48: once the schedule has moved on, a request can be rejected but not approved', async () => {
    const request = await addRequest(slots.current);
    await Schedule.updateOne({ _id: schedule._id }, { status: 'Processed' });
    assertError(await decide(request._id, { decision: 'Approved', approvedSlotId: String(slots.fits._id) }), 409, /schedule is Processed/);
    const res = await decide(request._id, { decision: 'Rejected' });
    assert.equal(res.status, 200, res.text);
    await Schedule.updateOne({ _id: schedule._id }, { status: 'Ready for Student Review' });
  });

  // Req 119 (Team 2): the student's Advisor hears when a request is submitted and when it is withdrawn
  it('req 119: notifies the Advisor on submit and on withdraw', async () => {
    const res = await as(tokens.student, 'post', '/api/slot-change-requests').send({ slotId: String(slots.math._id) });
    assert.equal(res.status, 201, res.text);
    const id = res.body.request.requestId;
    const submitted = await Notification.findOne({ user: advisorId, title: 'Slot-change request submitted' }).lean();
    assert.match(submitted?.message ?? '', /submitted a slot-change request for the MATH 103 lecture\. It is waiting for your response\.$/);

    const withdrawn = await as(tokens.student, 'patch', `/api/slot-change-requests/${id}/withdraw`);
    assert.equal(withdrawn.status, 200, withdrawn.text);
    const note = await Notification.findOne({ user: advisorId, title: 'Slot-change request withdrawn' }).lean();
    assert.match(note?.message ?? '', /withdrew their slot-change request for the MATH 103 lecture\. No response is needed\.$/);
  });
});
