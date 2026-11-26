// API tests for requirement 28, run against Timeplex_test: a Coordinator creates a standard schedule
// template (a lecture group, then tutorial groups under it) from Team 3's published slots.
//
// Terms, courses, offerings and slots are saved through their models, so the tests do not depend on
// the administrator endpoints that create them.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import {
  LectureGroup, LectureGroupSlot, TutorialGroup, TutorialGroupSlot, Schedule, ScheduleSlot,
} from '../src/modules/schedules/schedules.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { PERIODS } from '../src/modules/schedules/schedules.rules.js';

// The first teaching period of a day; every fixture slot at 08:30 falls inside it
const FIRST = PERIODS[0].startTime;

const SLOW = { timeout: 120_000 };
const newId = () => String(new mongoose.Types.ObjectId());

let term;
let coordinator; // access token
let student;     // access token
const slot = {}; // name -> slot id, e.g. slot['CSEN L1']
const offerings = {}; // course code -> { offering, course }

const as = (token, method, url) => api()[method](url).set('Authorization', `Bearer ${token}`);
const postLectureGroup = (body, token = coordinator) => as(token, 'post', '/api/lecture-groups').send(body);
const postTutorialGroup = (body, token = coordinator) => as(token, 'post', '/api/tutorial-groups').send(body);

const lectureGroupBody = (lectureGroupNum, names, overrides = {}) => ({
  termId: String(term._id),
  major: 'CSEN',
  semester: 1,
  lectureGroupNum,
  slotIds: names.map((name) => slot[name]),
  ...overrides,
});

async function addCourse(code, hours) {
  assertTestDb();
  const { lectureHours = 0, tutorialHours = 0, labHours = 0 } = hours;
  return Course.create({
    code,
    name: `${code} course`,
    lectureHours,
    tutorialHours,
    labHours,
    creditHours: lectureHours + tutorialHours + labHours,
    courseType: 'core',
    faculty: 'MET',
    offeringSeasons: ['Winter'],
  });
}

// One offering with its slots. Each slot: [name, type, groupNumber, day, startTime, endTime, lectureGroup]
async function addOffering(course, admin, { status = 'published', major = 'CSEN' }, slots) {
  assertTestDb();
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    eligibleGroups: [{ major, semester: 1 }],
    status,
    createdBy: admin._id,
  });
  offerings[course.code] = { offering, course };
  await addSlots(course.code, slots);
}

// More slots for an existing offering
async function addSlots(code, slots) {
  assertTestDb();
  const { offering, course } = offerings[code];
  for (const [name, type, groupNumber, day, startTime, endTime, lectureGroup] of slots) {
    const saved = await Slot.create({
      offering: offering._id,
      term: term._id,
      course: course._id,
      type,
      groupNumber,
      lectureGroup,
      day,
      startTime,
      endTime,
      room: `R${Object.keys(slot).length + 1}`,
      maxCapacity: 25,
    });
    slot[name] = String(saved._id);
  }
}

describe('req 28: standard schedule templates', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    const admin = await createUser('administrator');
    coordinator = (await login(await createUser('coordinator'))).accessToken;
    student = (await login(await createUser('student'))).accessToken;

    term = await AcademicTerm.create({
      academicYear: '2026/2027',
      season: 'Winter',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-01-31'),
      teachingStartDate: new Date('2026-09-15'),
      teachingEndDate: new Date('2026-12-31'),
      registrationStartDate: new Date('2026-09-01'),
      registrationEndDate: new Date('2026-09-14'),
      advisingDeadline: new Date('2026-09-20'),
      swapDeadline: new Date('2026-09-25'),
    });

    const csen = await addCourse('CSEN 102', { lectureHours: 2, tutorialHours: 2, labHours: 2 });
    const math = await addCourse('MATH 103', { lectureHours: 4, tutorialHours: 4 });
    const phys = await addCourse('PHYS 101', { lectureHours: 2 });
    const dmet = await addCourse('DMET 101', { lectureHours: 2 });

    await addOffering(csen, admin, {}, [
      ['CSEN L1', 'Lecture', 1, 'Sat', '08:30', '10:00'],
      ['CSEN L2', 'Lecture', 2, 'Sat', '10:15', '11:45'],
      ['CSEN T1', 'Tutorial', 1, 'Tue', '08:30', '10:00', 1],
      ['CSEN Lab1', 'Lab', 1, 'Tue', '10:15', '11:45', 1],
      ['CSEN T3', 'Tutorial', 3, 'Wed', '10:15', '11:45', 2], // belongs to Lecture 2
    ]);
    await addOffering(math, admin, {}, [
      ['MATH L1 Sun', 'Lecture', 1, 'Sun', '08:30', '10:00'], // Lecture 1 meets twice a week
      ['MATH L1 Mon', 'Lecture', 1, 'Mon', '08:30', '10:00'],
      ['MATH L2', 'Lecture', 2, 'Sat', '08:30', '10:00'],     // overlaps CSEN L1
      ['MATH T1', 'Tutorial', 1, 'Wed', '08:30', '10:00', 1],
      ['MATH T9', 'Tutorial', 9, 'Sat', '09:00', '10:30', 1], // overlaps CSEN L1
    ]);
    await addOffering(phys, admin, { status: 'draft' }, [['PHYS L1', 'Lecture', 1, 'Thu', '08:30', '10:00']]);
    await addOffering(dmet, admin, { major: 'DMET' }, [['DMET L1', 'Lecture', 1, 'Thu', '10:15', '11:45']]);
  });

  after(async () => {
    await dropTestDb();
  });

  describe('GET /api/slots/available', () => {
    const url = () => `/api/slots/available?termId=${term._id}&major=CSEN&semester=1`;

    it('is for coordinators only', async () => {
      assertError(await api().get(url()), 401);
      assertError(await as(student, 'get', url()), 403);
    });

    it('lists only slots of published offerings open to the major and semester', async () => {
      const res = await as(coordinator, 'get', url());
      assert.equal(res.status, 200, res.text);
      const codes = new Set(res.body.slots.map((s) => s.courseCode));
      assert.deepEqual([...codes].sort(), ['CSEN 102', 'MATH 103']);
      assert.equal(res.body.slots.length, 10);
      const lab = res.body.slots.find((s) => s.type === 'Lab');
      assert.equal(lab.lectureGroup, 1);
      assert.equal(lab.remainingCapacity, 25);
    });

    it('filters by type and rejects a missing or bad filter', async () => {
      const res = await as(coordinator, 'get', `${url()}&type=Lecture`);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.slots.length, 5);
      assert.ok(res.body.slots.every((s) => s.type === 'Lecture'));
      assertError(await as(coordinator, 'get', `/api/slots/available?termId=${term._id}`), 400);
      assertError(await as(coordinator, 'get', `${url()}&type=Seminar`), 400);
      assertError(await as(coordinator, 'get', `/api/slots/available?termId=${newId()}&major=CSEN&semester=1`), 404);
    });
  });

  describe('POST /api/lecture-groups', () => {
    it('is for coordinators only', async () => {
      const body = lectureGroupBody(1, ['CSEN L1']);
      assertError(await api().post('/api/lecture-groups').send(body), 401);
      assertError(await postLectureGroup(body, student), 403);
    });

    it('rejects slots that cannot be used, and saves nothing', async () => {
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1'], { termId: newId() })), 404);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1'], { slotIds: [slot['CSEN L1'], newId()] })), 400, /Unknown slot/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'CSEN T1'])), 400, /Only Lecture slots/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'PHYS L1'])), 400, /not published/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'DMET L1'])), 400, /not open to CSEN semester 1/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'CSEN L2'])), 400, /more than one Lecture group/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'MATH L1 Sun'])), 400, /missing: MATH 103 Lecture 1 \(Mon/);
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'MATH L2'])), 409, /clashes with/);
      assert.equal(await LectureGroup.countDocuments(), 0);
      assert.equal(await LectureGroupSlot.countDocuments(), 0);
    });

    it('creates the group with all its lecture slots', async () => {
      const res = await postLectureGroup(lectureGroupBody(1, ['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon']));
      assert.equal(res.status, 201, res.text);
      const { lectureGroup } = res.body;
      assert.equal(lectureGroup.major, 'CSEN');
      assert.equal(lectureGroup.lectureGroupNum, 1);
      assert.equal(lectureGroup.slots.length, 3);
      assert.equal(await LectureGroupSlot.countDocuments({ lectureGroupId: lectureGroup.lectureGroupId }), 3);
      slot.L1 = lectureGroup.lectureGroupId;
    });

    it('refuses the same group number twice', async () => {
      assertError(await postLectureGroup(lectureGroupBody(1, ['CSEN L2'])), 409, /already has lecture group 1/);
    });
  });

  describe('POST /api/tutorial-groups', () => {
    const body = (tutorialNum, names, lectureGroupId = slot.L1) => ({
      lectureGroupId,
      tutorialNum,
      slotIds: names.map((name) => slot[name]),
    });

    it('is for coordinators only', async () => {
      assertError(await api().post('/api/tutorial-groups').send(body(1, ['CSEN T1'])), 401);
      assertError(await postTutorialGroup(body(1, ['CSEN T1']), student), 403);
    });

    it('rejects slots that do not fit the lecture group, and saves nothing', async () => {
      assertError(await postTutorialGroup(body(1, ['CSEN T1'], newId())), 404, 'Lecture group not found');
      assertError(await postTutorialGroup(body(1, ['CSEN T1', 'CSEN L1'])), 400, /Only Tutorial and Lab slots/);
      assertError(await postTutorialGroup(body(1, ['CSEN T3'])), 400, /belongs to lecture group 2 of CSEN 102/);
      assertError(await postTutorialGroup(body(1, ['CSEN T1', 'MATH T9'])), 409, /clashes with/);
      assert.equal(await TutorialGroup.countDocuments(), 0);
      assert.equal(await TutorialGroupSlot.countDocuments(), 0);
    });

    it('rejects a tutorial whose course has no lecture in the lecture group', async () => {
      const res = await postLectureGroup(lectureGroupBody(5, ['CSEN L1']));
      assert.equal(res.status, 201, res.text);
      assertError(
        await postTutorialGroup(body(1, ['MATH T1'], res.body.lectureGroup.lectureGroupId)),
        400,
        /no lecture for: MATH 103/
      );
    });

    it('creates the group as a draft with its tutorial and lab slots', async () => {
      const res = await postTutorialGroup(body(1, ['CSEN T1', 'CSEN Lab1', 'MATH T1']));
      assert.equal(res.status, 201, res.text);
      const { tutorialGroup } = res.body;
      assert.equal(tutorialGroup.group, 'L1/T1');
      assert.equal(tutorialGroup.status, 'Draft');
      assert.equal(tutorialGroup.slots.length, 3);
      assert.equal(await TutorialGroupSlot.countDocuments({ tutorialGroupId: tutorialGroup.tutorialGroupId }), 3);
    });

    it('refuses the same tutorial number twice under one lecture group', async () => {
      assertError(await postTutorialGroup(body(1, ['CSEN T1'])), 409, /already has tutorial group 1/);
    });
  });

  // By now: L1 = CSEN L1 (Sat) + MATH L1 (Sun, Mon); L1/T1 adds CSEN T1 + Lab1 (Tue) and MATH T1 (Wed);
  // L5 = CSEN L1 only
  describe('GET /api/template-groups/free-periods', () => {
    const url = () => `/api/template-groups/free-periods?termId=${term._id}`;

    it('is for coordinators and administrators', async () => {
      assertError(await api().get(url()), 401);
      assertError(await as(student, 'get', url()), 403);
    });

    it('lists the free periods of every lecture group and tutorial group', async () => {
      const res = await as(coordinator, 'get', url());
      assert.equal(res.status, 200, res.text);
      const [l1, l5] = res.body.lectureGroups;
      assert.equal(l1.lectureGroupNum, 1);
      assert.equal(l1.freePeriods.length, 30 - 3);
      assert.ok(!l1.freePeriods.some((p) => p.day === 'Sat' && p.startTime === FIRST));
      assert.equal(l1.tutorialGroups.length, 1);
      assert.equal(l1.tutorialGroups[0].group, 'L1/T1');
      assert.equal(l1.tutorialGroups[0].freePeriods.length, 30 - 6);
      assert.equal(l5.freePeriods.length, 30 - 1);
      assert.deepEqual(l5.tutorialGroups, []);
    });
  });

  describe('GET /api/slots/:id/move-options', () => {
    const url = (name, time) => `/api/slots/${slot[name]}/move-options${time ? `?day=${time[0]}&startTime=${time[1]}&endTime=${time[2]}` : ''}`;
    const isFree = (body, day, startTime) => body.freePeriods.some((p) => p.day === day && p.startTime === startTime);

    it('reports a clash inside a template that uses the slot', async () => {
      const res = await as(coordinator, 'get', url('MATH T1', ['Tue', '08:30', '10:00']));
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body.usedBy, ['L1/T1']);
      assert.equal(res.body.clashFree, false);
      assert.equal(res.body.clashes[0].group, 'L1/T1');
      assert.equal(res.body.clashes[0].slots[0].courseCode, 'CSEN 102');
    });

    it('accepts a free time and suggests the periods free in every template using the slot', async () => {
      const res = await as(coordinator, 'get', url('MATH T1', ['Thu', '08:30', '10:00']));
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.clashFree, true);
      assert.deepEqual(res.body.clashes, []);
      assert.ok(isFree(res.body, 'Wed', FIRST), "the slot's own current time stays available");
      assert.ok(!isFree(res.body, 'Sat', FIRST), 'taken by a lecture of the parent group');
      assert.equal(res.body.freePeriods.length, 30 - 5);
    });

    it('checks every template a lecture is part of', async () => {
      const res = await as(coordinator, 'get', url('CSEN L1', ['Tue', '08:30', '10:00']));
      assert.equal(res.status, 200, res.text);
      assert.deepEqual([...res.body.usedBy].sort(), ['L1', 'L1/T1', 'L5']);
      assert.deepEqual(res.body.clashes.map((clash) => clash.group), ['L1/T1']);
    });

    it('works without a new time, for unused slots, and rejects bad input', async () => {
      const unused = await as(coordinator, 'get', url('CSEN L2'));
      assert.equal(unused.status, 200, unused.text);
      assert.deepEqual(unused.body.usedBy, []);
      assert.equal(unused.body.clashFree, null);
      assert.equal(unused.body.freePeriods.length, 30);
      assertError(await as(coordinator, 'get', `/api/slots/${newId()}/move-options`), 404, 'Slot not found');
      assertError(await as(coordinator, 'get', `${url('CSEN L2')}?day=Tue`), 400);
      assertError(await as(student, 'get', url('CSEN L2')), 403);
    });
  });

  // Requirement 29. One student is put in L1/T1 through the models (assigning students is req 30):
  // a Processed schedule holding every slot of the template, with one seat taken in each.
  describe('req 29: update a template', () => {
    const TEMPLATE = ['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon', 'CSEN T1', 'CSEN Lab1', 'MATH T1'];
    let tutorialGroupId;
    let scheduleId;

    const patchLecture = (id, body, token = coordinator) => as(token, 'patch', `/api/lecture-groups/${id}`).send(body);
    const patchTutorial = (id, body, token = coordinator) => as(token, 'patch', `/api/tutorial-groups/${id}`).send(body);
    const ids = (names) => names.map((name) => slot[name]);
    const seats = async (name) => (await Slot.findById(slot[name])).assignedCount;
    const studentSlots = async () => (await ScheduleSlot.distinct('slotId', { scheduleId })).map(String).sort();

    before(async () => {
      await addSlots('CSEN 102', [['CSEN T2', 'Tutorial', 2, 'Thu', '08:30', '10:00', 1]]);
      const admin = await createUser('administrator');
      const huma = await addCourse('HUMA 101', { lectureHours: 2 });
      await addOffering(huma, admin, {}, [['HUMA L1', 'Lecture', 1, 'Thu', '12:00', '13:30']]);

      tutorialGroupId = String((await TutorialGroup.findOne({ lectureGroupId: slot.L1 }))._id);
      const learner = await createUser('student');
      const schedule = await Schedule.create({
        student: learner._id, termId: term._id, studentType: 'normal', tutorialGroupId, status: 'Processed',
      });
      scheduleId = schedule._id;
      await ScheduleSlot.insertMany(ids(TEMPLATE).map((slotId) => ({ scheduleId, slotId })));
      await Slot.updateMany({ _id: { $in: ids(TEMPLATE) } }, { assignedCount: 1 });
    });

    it('is for coordinators only and rejects bad input', async () => {
      assertError(await api().patch(`/api/lecture-groups/${slot.L1}`).send({ lectureGroupNum: 2 }), 401);
      assertError(await patchLecture(slot.L1, { lectureGroupNum: 2 }, student), 403);
      assertError(await patchTutorial(tutorialGroupId, { tutorialNum: 2 }, student), 403);
      assertError(await patchLecture(slot.L1, {}), 400);
      assertError(await patchTutorial(tutorialGroupId, { status: 'Open' }), 400);
      assertError(await patchLecture(newId(), { lectureGroupNum: 2 }), 404, 'Lecture group not found');
      assertError(await patchTutorial(newId(), { tutorialNum: 2 }), 404, 'Tutorial group not found');
    });

    it('lists the templates of a term with their slots and student counts', async () => {
      const res = await as(coordinator, 'get', `/api/lecture-groups?termId=${term._id}`);
      assert.equal(res.status, 200, res.text);
      const l1 = res.body.lectureGroups.find((group) => group.lectureGroupNum === 1);
      assert.equal(l1.slots.length, 3);
      assert.equal(l1.tutorialGroups[0].group, 'L1/T1');
      assert.equal(l1.tutorialGroups[0].slots.length, 3);
      assert.equal(l1.tutorialGroups[0].studentCount, 1);
      assertError(await as(student, 'get', `/api/lecture-groups?termId=${term._id}`), 403);
    });

    it('renumbers a group, and refuses a number already in use', async () => {
      assertError(await patchLecture(slot.L1, { lectureGroupNum: 5 }), 409, /already has lecture group 5/);
      const res = await patchLecture(slot.L1, { lectureGroupNum: 7 });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.lectureGroup.lectureGroupNum, 7);
      assert.equal(res.body.lectureGroup.studentsUpdated, 0);
      const back = await patchLecture(slot.L1, { lectureGroupNum: 1 });
      assert.equal(back.status, 200, back.text);

      const tutorial = await patchTutorial(tutorialGroupId, { tutorialNum: 4 });
      assert.equal(tutorial.status, 200, tutorial.text);
      assert.equal(tutorial.body.tutorialGroup.group, 'L1/T4');
      assert.equal((await patchTutorial(tutorialGroupId, { tutorialNum: 1 })).status, 200);
    });

    it('moves a lecture group to another term, major or semester, and refuses a move that does not fit', async () => {
      // L1 has a student in L1/T1: it can't move
      assertError(await patchLecture(slot.L1, { semester: 2 }), 409, /student\(s\) are assigned to its tutorial groups/);
      assertError(await patchLecture(slot.L1, { termId: newId() }), 404);

      // L5 (CSEN L1 only, no tutorial groups, no students)
      const l5 = String((await LectureGroup.findOne({ termId: term._id, lectureGroupNum: 5 }))._id);
      // its lecture is not open to CSEN semester 2, nor to DMET
      assertError(await patchLecture(l5, { semester: 2 }), 400, /not open to CSEN semester 2/);
      assertError(await patchLecture(l5, { major: 'DMET' }), 400, /not open to DMET semester 1/);
      assert.equal((await LectureGroup.findById(l5)).major, 'CSEN', 'nothing was saved');

      // with a DMET lecture it moves to DMET semester 1
      const moved = await patchLecture(l5, { major: 'DMET', slotIds: ids(['DMET L1']) });
      assert.equal(moved.status, 200, moved.text);
      assert.equal(moved.body.lectureGroup.major, 'DMET');
      assert.deepEqual(moved.body.lectureGroup.slots.map((s) => s.courseCode), ['DMET 101']);

      // and back, as the later tests expect it
      const back = await patchLecture(l5, { major: 'CSEN', slotIds: ids(['CSEN L1']) });
      assert.equal(back.status, 200, back.text);
      assert.equal(back.body.lectureGroup.major, 'CSEN');
    });

    it('publishes a complete template and refuses an incomplete one', async () => {
      const incomplete = await postTutorialGroup({ lectureGroupId: slot.L1, tutorialNum: 2, slotIds: ids(['CSEN T2']) });
      assert.equal(incomplete.status, 201, incomplete.text);
      assertError(
        await patchTutorial(incomplete.body.tutorialGroup.tutorialGroupId, { status: 'Published' }),
        400,
        /missing: CSEN 102 Lab, MATH 103 Tutorial/
      );

      const res = await patchTutorial(tutorialGroupId, { status: 'Published' });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.tutorialGroup.status, 'Published');
      assertError(await patchTutorial(tutorialGroupId, { status: 'Draft' }), 409, /1 student\(s\) are assigned/);
    });

    it("replaces a tutorial slot and moves the assigned student's slot and seat", async () => {
      const res = await patchTutorial(tutorialGroupId, { slotIds: ids(['CSEN T2', 'CSEN Lab1', 'MATH T1']) });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.tutorialGroup.studentsUpdated, 1);
      assert.deepEqual(
        await studentSlots(),
        ids(['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon', 'CSEN T2', 'CSEN Lab1', 'MATH T1']).sort()
      );
      assert.equal(await seats('CSEN T1'), 0);
      assert.equal(await seats('CSEN T2'), 1);
      assert.equal(await TutorialGroupSlot.countDocuments({ tutorialGroupId }), 3);
    });

    it('changes nothing when an added slot has no seat for the assigned students', async () => {
      await Slot.updateOne({ _id: slot['CSEN T1'] }, { assignedCount: 25 });
      const before = await studentSlots();
      assertError(
        await patchTutorial(tutorialGroupId, { slotIds: ids(['CSEN T1', 'CSEN Lab1', 'MATH T1']) }),
        409,
        /Not enough seats for the 1 assigned student/
      );
      assert.deepEqual(await studentSlots(), before);
      assert.equal(await seats('CSEN T2'), 1);
      await Slot.updateOne({ _id: slot['CSEN T1'] }, { assignedCount: 0 });
    });

    it('refuses tutorial slots that break the rules of a template', async () => {
      assertError(await patchTutorial(tutorialGroupId, { slotIds: ids(['CSEN T3', 'CSEN Lab1', 'MATH T1']) }), 400, /belongs to lecture group 2/);
      assertError(await patchTutorial(tutorialGroupId, { slotIds: ids(['CSEN T2', 'CSEN Lab1', 'MATH T9']) }), 409, /clashes with/);
      assertError(await patchTutorial(tutorialGroupId, { slotIds: ids(['CSEN T2', 'MATH T1']) }), 400, /missing: CSEN 102 Lab/);
    });

    it('adds a lecture to the lecture group and to every student under it', async () => {
      const res = await patchLecture(slot.L1, { slotIds: ids(['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon', 'HUMA L1']) });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.lectureGroup.slots.length, 4);
      assert.equal(res.body.lectureGroup.studentsUpdated, 1);
      assert.ok((await studentSlots()).includes(slot['HUMA L1']));
      assert.equal(await seats('HUMA L1'), 1);
    });

    it('removes a lecture again and gives the seat back', async () => {
      const res = await patchLecture(slot.L1, { slotIds: ids(['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon']) });
      assert.equal(res.status, 200, res.text);
      assert.ok(!(await studentSlots()).includes(slot['HUMA L1']));
      assert.equal(await seats('HUMA L1'), 0);
    });

    it('refuses a lecture change that breaks a tutorial group under it', async () => {
      const before = await studentSlots();
      assertError(
        await patchLecture(slot.L1, { slotIds: ids(['CSEN L2', 'MATH L1 Sun', 'MATH L1 Mon']) }),
        409,
        /Tutorial group L1\/T1 would no longer fit: .*belongs to lecture group 1/
      );
      assertError(
        await patchLecture(slot.L1, { slotIds: ids(['CSEN L1']) }),
        409,
        /would no longer fit: The lecture group has no lecture for: MATH 103/
      );
      assert.deepEqual(await studentSlots(), before);
      assert.equal(await LectureGroupSlot.countDocuments({ lectureGroupId: slot.L1 }), 3);
    });
  });

  // Requirement 30. By now L1/T1 is Published (CSEN T2, CSEN Lab1, MATH T1) and holds the one student
  // req 29 placed in it. Two more published groups are built here: L1/T2 under the same lecture
  // group, and L2/T3 under another one.
  describe('req 30: assign students to a group', () => {
    const L1 = ['CSEN L1', 'MATH L1 Sun', 'MATH L1 Mon'];
    const T1 = [...L1, 'CSEN T2', 'CSEN Lab1', 'MATH T1'];
    const T2 = [...L1, 'CSEN T1', 'CSEN Lab1', 'MATH T1'];
    const T3 = ['CSEN L2', 'MATH L2', 'CSEN T3', 'CSEN Lab3', 'MATH T5'];
    const group = {}; // label -> tutorial group id
    let admin;        // access token
    let omar;         // students of CSEN semester 1
    let mona;
    let sara;

    const ids = (names) => names.map((name) => slot[name]).sort();
    const seats = async (name) => (await Slot.findById(slot[name])).assignedCount;
    const scheduleOf = (user) => Schedule.findOne({ student: user._id, termId: term._id }).lean();
    const slotsOf = async (user) => {
      const schedule = await scheduleOf(user);
      return (await ScheduleSlot.distinct('slotId', { scheduleId: schedule._id })).map(String).sort();
    };
    const assign = (label, users, token = coordinator, overrides = {}) =>
      as(token, 'post', '/api/schedules/assign').send({
        termId: String(term._id),
        tutorialGroupId: group[label],
        studentIds: users.map((user) => String(user._id)),
        ...overrides,
      });
    const freshman = (overrides = {}) => createUser('student', { currentSemester: 1, ...overrides });
    // req 117: the titles of the student's schedule-processed notifications, oldest first
    const processedNotes = async (user) => (await Notification.find({ user: user._id, type: 'schedule_processed' })
      .sort({ createdAt: 1, _id: 1 }).lean()).map((note) => note.title);

    before(async () => {
      admin = (await login(await createUser('administrator'))).accessToken;
      [omar, mona, sara] = [await freshman(), await freshman(), await freshman()];

      await addSlots('CSEN 102', [['CSEN Lab3', 'Lab', 3, 'Thu', '10:15', '11:45', 2]]);
      await addSlots('MATH 103', [['MATH T5', 'Tutorial', 5, 'Thu', '13:45', '15:15', 2]]);

      const first = await TutorialGroup.findOne({ lectureGroupId: slot.L1, tutorialNum: 1 });
      const second = await TutorialGroup.findOne({ lectureGroupId: slot.L1, tutorialNum: 2 });
      group['L1/T1'] = String(first._id);
      group['L1/T2'] = String(second._id);

      // L1/T2: completed and published through req 29
      const completed = await as(coordinator, 'patch', `/api/tutorial-groups/${group['L1/T2']}`)
        .send({ slotIds: ['CSEN T1', 'CSEN Lab1', 'MATH T1'].map((name) => slot[name]), status: 'Published' });
      assert.equal(completed.status, 200, completed.text);

      // L2/T3: a second lecture group with its own tutorial group
      const lecture = await postLectureGroup(lectureGroupBody(2, ['CSEN L2', 'MATH L2']));
      assert.equal(lecture.status, 201, lecture.text);
      const tutorial = await postTutorialGroup({
        lectureGroupId: lecture.body.lectureGroup.lectureGroupId,
        tutorialNum: 3,
        slotIds: ['CSEN T3', 'CSEN Lab3', 'MATH T5'].map((name) => slot[name]),
      });
      assert.equal(tutorial.status, 201, tutorial.text);
      group['L2/T3'] = tutorial.body.tutorialGroup.tutorialGroupId;
      const published = await as(coordinator, 'patch', `/api/tutorial-groups/${group['L2/T3']}`).send({ status: 'Published' });
      assert.equal(published.status, 200, published.text);

      // a draft group, which cannot receive students
      const draft = await postTutorialGroup({ lectureGroupId: slot.L1, tutorialNum: 9, slotIds: [slot['CSEN T1']] });
      assert.equal(draft.status, 201, draft.text);
      group['L1/T9'] = draft.body.tutorialGroup.tutorialGroupId;
    });

    it('is for coordinators only and rejects bad input', async () => {
      const body = { termId: String(term._id), tutorialGroupId: group['L1/T1'], studentIds: [String(omar._id)] };
      assertError(await api().post('/api/schedules/assign').send(body), 401);
      assertError(await assign('L1/T1', [omar], student), 403);
      assertError(await assign('L1/T1', [omar], admin), 403);
      assertError(await as(coordinator, 'post', '/api/schedules/assign').send({ tutorialGroupId: group['L1/T1'] }), 400);
      assertError(await assign('L1/T1', [omar], coordinator, { studentIds: [] }), 400);
      assertError(await assign('L1/T1', [omar], coordinator, { tutorialGroupId: newId() }), 404, 'Tutorial group not found');
    });

    it('refuses a draft group and a group of another term', async () => {
      assertError(await assign('L1/T9', [omar]), 409, /L1\/T9 is still a draft/);
      assertError(await assign('L1/T1', [omar], coordinator, { termId: newId() }), 400, /belongs to another term/);
      assert.equal(await scheduleOf(omar), null);
    });

    it('refuses the whole request when one student cannot join the group', async () => {
      const senior = await createUser('student');                                // semester 5
      const dmet = await freshman({ major: 'DMET' });
      const advising = await freshman({ studentType: 'advising' });
      const inactive = await freshman({ isActive: false });
      const staff = await createUser('advisor');

      assertError(await assign('L1/T1', [omar, senior]), 400, /is in semester 5, but the group is for semester 1/);
      assertError(await assign('L1/T1', [omar, dmet]), 400, /is in DMET, but the group is for CSEN/);
      assertError(await assign('L1/T1', [omar, advising]), 400, /is not a normal student/);
      assertError(await assign('L1/T1', [omar, inactive]), 400, /has a deactivated account/);
      assertError(await assign('L1/T1', [omar, staff]), 400, /Unknown student/);
      assertError(await assign('L1/T1', [omar], coordinator, { studentIds: [String(omar._id), newId()] }), 400, /Unknown student/);
      assert.equal(await scheduleOf(omar), null);
      assert.equal(await seats('CSEN L1'), 1);
    });

    it('gives each student a processed schedule copied from the template, and a seat in every slot', async () => {
      const res = await assign('L1/T1', [omar, mona]);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.group, 'L1/T1');
      assert.deepEqual(res.body.students.map((entry) => entry.outcome), ['assigned', 'assigned']);
      assert.equal(res.body.students[0].studentId, omar.studentId);

      for (const user of [omar, mona]) {
        const schedule = await scheduleOf(user);
        assert.equal(schedule.status, 'Processed');
        assert.equal(schedule.studentType, 'normal');
        assert.equal(String(schedule.tutorialGroupId), group['L1/T1']);
        assert.equal(schedule.version, 1);
        assert.ok(schedule.processedAt);
        assert.deepEqual(await slotsOf(user), ids(T1));
        assert.deepEqual(await processedNotes(user), ['Your schedule is ready']); // req 117
      }
      for (const name of T1) assert.equal(await seats(name), 3, name); // req 29's student + these two
    });

    it('lets the student see the schedule', async () => {
      const res = await as((await login(omar)).accessToken, 'get', '/api/schedules/me');
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.schedule.group, 'L1/T1');
      assert.equal(res.body.schedule.status, 'Processed');
      assert.equal(res.body.schedule.slots.length, 6);
    });

    it('changes nothing for a student who is already in the group', async () => {
      const res = await assign('L1/T1', [omar]);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.students[0].outcome, 'unchanged');
      assert.equal((await scheduleOf(omar)).version, 1);
      assert.deepEqual(await processedNotes(omar), ['Your schedule is ready']); // nothing new to tell
      assert.equal(await seats('CSEN T2'), 3);
    });

    it('reassigns within the same lecture group: tutorial slots change, lecture seats stay', async () => {
      const res = await assign('L1/T2', [omar]);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.students[0].outcome, 'reassigned');
      assert.deepEqual(await slotsOf(omar), ids(T2));
      assert.deepEqual(await processedNotes(omar), ['Your schedule is ready', 'Your group changed']); // req 117
      const schedule = await scheduleOf(omar);
      assert.equal(String(schedule.tutorialGroupId), group['L1/T2']);
      assert.equal(schedule.version, 2);
      assert.equal(await seats('CSEN T2'), 2);
      assert.equal(await seats('CSEN T1'), 1);
      assert.equal(await seats('CSEN L1'), 3);
      assert.equal(await seats('CSEN Lab1'), 3);
    });

    it('reassigns to another lecture group: every seat moves', async () => {
      const res = await assign('L2/T3', [mona]);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.group, 'L2/T3');
      assert.equal(res.body.students[0].outcome, 'reassigned');
      assert.deepEqual(await slotsOf(mona), ids(T3));
      assert.equal(await seats('CSEN L1'), 2);
      assert.equal(await seats('CSEN T2'), 1);
      for (const name of T3) assert.equal(await seats(name), 1, name);
    });

    it('assigns nobody when a slot has no seat left', async () => {
      await Slot.updateOne({ _id: slot['MATH T5'] }, { assignedCount: 25 });
      assertError(await assign('L2/T3', [sara, omar]), 409, /Not enough seats: MATH 103 Tutorial 5 .* has 0 left, 2 needed/);
      assert.equal(await scheduleOf(sara), null);
      assert.deepEqual(await slotsOf(omar), ids(T2));
      assert.equal(await seats('CSEN L2'), 1);
      await Slot.updateOne({ _id: slot['MATH T5'] }, { assignedCount: 1 });
    });

    it('refuses a template that is no longer usable', async () => {
      await CourseOffering.updateOne({ _id: offerings['MATH 103'].offering._id }, { status: 'draft' });
      assertError(await assign('L1/T1', [sara]), 409, /Template L1\/T1 must be updated before students are assigned: .*not published/);
      assert.equal(await scheduleOf(sara), null);
      await CourseOffering.updateOne({ _id: offerings['MATH 103'].offering._id }, { status: 'published' });
    });

    it('never overwrites an advising schedule', async () => {
      const mixed = await freshman();
      await Schedule.create({ student: mixed._id, termId: term._id, studentType: 'advising', status: 'Draft' });
      assertError(await assign('L1/T1', [mixed, sara]), 409, /already has an advising schedule/);
      assert.equal(await scheduleOf(sara), null);
      assert.equal((await scheduleOf(mixed)).studentType, 'advising');
    });

    it('blocks unpublishing an offering that assigned students use (req 27)', async () => {
      const url = `/api/offerings/${offerings['CSEN 102'].offering._id}/status`;
      assertError(await as(admin, 'patch', url).send({ status: 'draft' }), 409, /Cannot unpublish: \d+ schedule\(s\) use this offering/);
      assert.equal((await CourseOffering.findById(offerings['CSEN 102'].offering._id)).status, 'published');
    });
  });

  // Requirement 49: a student downloads their processed schedule as a PDF
  describe('req 49: download my processed schedule', () => {
    const PDF = '/api/schedules/me/pdf';
    let normal;   // { user, token }: a normal student assigned to L1/T1
    let advising; // { user, token }: an advising student whose schedule is not processed yet

    // supertest does not buffer application/pdf by itself
    const asBuffer = (res, done) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    };
    const download = (token, url = PDF) => as(token, 'get', url).buffer(true).parse(asBuffer);

    before(async () => {
      const tutorialGroup = await TutorialGroup.findOne({ lectureGroupId: slot.L1, tutorialNum: 1 });
      const user = await createUser('student', { currentSemester: 1 });
      const assigned = await as(coordinator, 'post', '/api/schedules/assign').send({
        termId: String(term._id), tutorialGroupId: String(tutorialGroup._id), studentIds: [String(user._id)],
      });
      assert.equal(assigned.status, 200, assigned.text);
      normal = { user, token: (await login(user)).accessToken };

      const other = await createUser('student', { currentSemester: 1, studentType: 'advising' });
      const schedule = await Schedule.create({
        student: other._id, termId: term._id, studentType: 'advising', status: 'Ready for Student Review',
      });
      await ScheduleSlot.create({ scheduleId: schedule._id, slotId: slot['CSEN L1'] });
      advising = { user: other, token: (await login(other)).accessToken, scheduleId: schedule._id };
    });

    it('is for students only and rejects a bad term id', async () => {
      assertError(await api().get(PDF), 401);
      assertError(await as(coordinator, 'get', PDF), 403);
      assertError(await as(normal.token, 'get', `${PDF}?termId=abc`), 400);
    });

    it('answers 404 as JSON when the student has no schedule', async () => {
      assertError(await as(student, 'get', PDF), 404);
      assertError(await as(normal.token, 'get', `${PDF}?termId=${newId()}`), 404);
    });

    it('sends the processed schedule as a PDF file named after the student', async () => {
      const res = await download(normal.token);
      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /^application\/pdf/);
      assert.equal(res.headers['content-disposition'], `attachment; filename="schedule-${normal.user.studentId}.pdf"`);
      assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
      assert.ok(res.body.length > 1000, 'the document has content');

      const forTerm = await download(normal.token, `${PDF}?termId=${term._id}`);
      assert.equal(forTerm.status, 200);
    });

    it('refuses a schedule that is visible but not processed yet, then allows it once processed', async () => {
      assert.equal((await as(advising.token, 'get', '/api/schedules/me')).status, 200);
      assertError(await as(advising.token, 'get', PDF), 409, 'Your schedule can be downloaded once it is processed');

      await Schedule.updateOne({ _id: advising.scheduleId }, { status: 'Processed' });
      const res = await download(advising.token);
      assert.equal(res.status, 200);
      assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
    });
  });

  // Removing template groups. Runs last: by now some groups hold students and others do not.
  describe('DELETE /api/tutorial-groups/:id and /api/lecture-groups/:id', () => {
    const del = (path, token = coordinator) => as(token, 'delete', path);
    let lectureGroupId;
    let emptyId;

    before(async () => {
      const lecture = await postLectureGroup(lectureGroupBody(40, ['CSEN L1']));
      assert.equal(lecture.status, 201, lecture.text);
      lectureGroupId = lecture.body.lectureGroup.lectureGroupId;
      const tutorial = await postTutorialGroup({ lectureGroupId, tutorialNum: 41, slotIds: [slot['CSEN T1']] });
      assert.equal(tutorial.status, 201, tutorial.text);
      emptyId = tutorial.body.tutorialGroup.tutorialGroupId;
    });

    it('is for coordinators only and answers 404 for an unknown group', async () => {
      assertError(await api().delete(`/api/tutorial-groups/${emptyId}`), 401);
      assertError(await del(`/api/tutorial-groups/${emptyId}`, student), 403);
      assertError(await del(`/api/lecture-groups/${lectureGroupId}`, student), 403);
      assertError(await del(`/api/tutorial-groups/${newId()}`), 404, 'Tutorial group not found');
      assertError(await del(`/api/lecture-groups/${newId()}`), 404, 'Lecture group not found');
    });

    it('refuses a tutorial group, and its lecture group, while students are assigned', async () => {
      const used = await Schedule.findOne({ tutorialGroupId: { $ne: null } }).lean();
      const group = await TutorialGroup.findById(used.tutorialGroupId).lean();
      assertError(await del(`/api/tutorial-groups/${group._id}`), 409, /student\(s\) are assigned to L\d+\/T\d+/);
      assertError(await del(`/api/lecture-groups/${group.lectureGroupId}`), 409, /student\(s\) are assigned to tutorial groups of lecture group/);
      assert.ok(await TutorialGroup.exists({ _id: group._id }), 'the group is still there');
    });

    it('removes a tutorial group without students, and leaves its slots alone', async () => {
      const res = await del(`/api/tutorial-groups/${emptyId}`);
      assert.equal(res.status, 200, res.text);
      assert.match(res.body.message, /Tutorial group L40\/T41 removed/);
      assert.equal(await TutorialGroup.countDocuments({ _id: emptyId }), 0);
      assert.equal(await TutorialGroupSlot.countDocuments({ tutorialGroupId: emptyId }), 0);
      assert.ok(await Slot.exists({ _id: slot['CSEN T1'] }), "Team 3's slot is not deleted");
    });

    it('removes a lecture group with the tutorial groups under it', async () => {
      const again = await postTutorialGroup({ lectureGroupId, tutorialNum: 42, slotIds: [slot['CSEN T1']] });
      assert.equal(again.status, 201, again.text);
      const res = await del(`/api/lecture-groups/${lectureGroupId}`);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.removedTutorialGroups, 1);
      assert.equal(await LectureGroup.countDocuments({ _id: lectureGroupId }), 0);
      assert.equal(await LectureGroupSlot.countDocuments({ lectureGroupId }), 0);
      assert.equal(await TutorialGroup.countDocuments({ lectureGroupId }), 0);
    });
  });

  // A course open to CSEN and DMET: both majors attend its lecture, but each tutorial section
  // belongs to one of them.
  describe('CSEN and DMET share lectures, not tutorial sections', () => {
    const patchTutorial = (id, body) => as(coordinator, 'patch', `/api/tutorial-groups/${id}`).send(body);
    let csenLecture;
    let dmetLecture;
    let dmetGroupId;

    before(async () => {
      const admin = await createUser('administrator');
      const course = await addCourse('SHRD 101', { lectureHours: 2, tutorialHours: 2 });
      const offering = await CourseOffering.create({
        course: course._id,
        term: term._id,
        eligibleGroups: [{ major: 'CSEN', semester: 1 }, { major: 'DMET', semester: 1 }],
        status: 'published',
        createdBy: admin._id,
      });
      offerings[course.code] = { offering, course };
      await addSlots(course.code, [
        ['SHRD L1', 'Lecture', 1, 'Thu', '15:45', '17:15'],
        ['SHRD T1', 'Tutorial', 1, 'Wed', '15:45', '17:15', 1],
        ['SHRD T2', 'Tutorial', 2, 'Tue', '15:45', '17:15', 1],
      ]);
    });

    it('lets a lecture group of each major use the same lecture', async () => {
      const csen = await postLectureGroup(lectureGroupBody(60, ['SHRD L1']));
      assert.equal(csen.status, 201, csen.text);
      csenLecture = csen.body.lectureGroup.lectureGroupId;
      const dmet = await postLectureGroup(lectureGroupBody(1, ['SHRD L1'], { major: 'DMET' }));
      assert.equal(dmet.status, 201, dmet.text);
      dmetLecture = dmet.body.lectureGroup.lectureGroupId;
    });

    it("refuses a DMET tutorial group a section a CSEN group has, and accepts a free one", async () => {
      const csen = await postTutorialGroup({ lectureGroupId: csenLecture, tutorialNum: 1, slotIds: [slot['SHRD T1']] });
      assert.equal(csen.status, 201, csen.text);

      const taken = await postTutorialGroup({ lectureGroupId: dmetLecture, tutorialNum: 1, slotIds: [slot['SHRD T1']] });
      assertError(taken, 409, /SHRD 101 Tutorial 1 .* is a CSEN section \(in L60\/T1 \(CSEN semester 1\)\)\. CSEN and DMET share lectures, not tutorial or lab sections/);
      assert.equal(await TutorialGroup.countDocuments({ lectureGroupId: dmetLecture }), 0, 'nothing was saved');

      const free = await postTutorialGroup({ lectureGroupId: dmetLecture, tutorialNum: 1, slotIds: [slot['SHRD T2']] });
      assert.equal(free.status, 201, free.text);
      dmetGroupId = free.body.tutorialGroup.tutorialGroupId;
    });

    it('refuses it on an update too, and leaves the group as it was', async () => {
      assertError(await patchTutorial(dmetGroupId, { slotIds: [slot['SHRD T1']] }), 409, /is a CSEN section/);
      assert.deepEqual((await TutorialGroupSlot.distinct('slotId', { tutorialGroupId: dmetGroupId })).map(String), [slot['SHRD T2']]);
      // and the other way round: CSEN cannot take the section DMET has
      const csenGroup = await TutorialGroup.findOne({ lectureGroupId: csenLecture });
      assertError(await patchTutorial(csenGroup._id, { slotIds: [slot['SHRD T2']] }), 409, /is a DMET section/);
    });

    it('keeps a section the administrator set aside for one major away from the other', async () => {
      const { offering, course } = offerings['SHRD 101'];
      const dmetOnly = await Slot.create({
        offering: offering._id, term: term._id, course: course._id, type: 'Tutorial', groupNumber: 3, lectureGroup: 1, major: 'DMET',
        day: 'Mon', startTime: '15:45', endTime: '17:15', room: 'SHRD3', maxCapacity: 25,
      });
      const available = async (major) =>
        (await as(coordinator, 'get', `/api/slots/available?termId=${term._id}&major=${major}&semester=1&type=Tutorial`)).body.slots.map((s) => s.slotId);

      // not offered to CSEN, offered to DMET
      assert.ok(!(await available('CSEN')).includes(String(dmetOnly._id)), 'a DMET section is offered to CSEN');
      assert.ok((await available('DMET')).includes(String(dmetOnly._id)), 'a DMET section is not offered to DMET');

      // and refused for a CSEN group even though no template has it yet
      const csen = await postTutorialGroup({ lectureGroupId: csenLecture, tutorialNum: 7, slotIds: [String(dmetOnly._id)] });
      assertError(csen, 400, /SHRD 101 Tutorial 3 .*: it is a DMET section/);
      const dmet = await postTutorialGroup({ lectureGroupId: dmetLecture, tutorialNum: 7, slotIds: [String(dmetOnly._id)] });
      assert.equal(dmet.status, 201, dmet.text);
    });

    it('says which template uses each section when the available slots are listed', async () => {
      const res = await as(coordinator, 'get', `/api/slots/available?termId=${term._id}&major=DMET&semester=1&type=Tutorial`);
      assert.equal(res.status, 200, res.text);
      const usedBy = Object.fromEntries(res.body.slots.map((s) => [s.slotId, s.usedBy]));
      assert.match(usedBy[slot['SHRD T1']], /^L60\/T1 \(CSEN semester 1\)$/);
      assert.match(usedBy[slot['SHRD T2']], /^L1\/T1 \(DMET semester 1\)$/);
    });
  });
});
