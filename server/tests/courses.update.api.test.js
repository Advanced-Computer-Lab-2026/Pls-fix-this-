// API tests for requirement 20, run against Timeplex_test: an Administrator updates a course.
// Only the fields sent change; the university rules are checked on the course as it would look after
// the update; creditHours is recalculated; new prerequisites must exist and must not create a loop.
// When the hours change, ongoing and upcoming offerings whose slots no longer match are listed.
//
// Terms, courses, offerings and slots are saved through their models, so the tests do not depend on
// the administrator endpoints that create them. Term dates are relative to today.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;
const newId = () => String(new mongoose.Types.ObjectId());

let admin; // user document, for createdBy
let adminToken;
let studentToken;
const terms = {}; // past | upcoming -> term document

const patchCourse = (id, body, token = adminToken) =>
  api().patch(`/api/courses/${id}`).set('Authorization', `Bearer ${token}`).send(body);

// A semester-2 core course offered in Spring, with 2 + 2 + 2 hours
async function addCourse(code, overrides = {}) {
  assertTestDb();
  return Course.create({
    code,
    name: `${code} course`,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    creditHours: 6,
    courseType: 'core',
    faculty: 'MET',
    recommendedFor: [{ major: 'CSEN', semester: 2 }],
    offeringSeasons: ['Spring'],
    ...overrides,
  });
}

// A term running from `fromDays` to `toDays` days from today
async function addTerm(academicYear, fromDays, toDays) {
  assertTestDb();
  const start = new Date(Date.now() + fromDays * DAY);
  const end = new Date(Date.now() + toDays * DAY);
  return AcademicTerm.create({
    academicYear,
    season: 'Spring',
    startDate: start,
    endDate: end,
    teachingStartDate: start,
    teachingEndDate: end,
    registrationStartDate: start,
    registrationEndDate: end,
    advisingDeadline: start,
    swapDeadline: start,
  });
}

// An offering of the course in the term with one weekly lecture (matches 2 lecture hours)
async function addOffering(course, term) {
  assertTestDb();
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    eligibleGroups: [{ major: 'CSEN', semester: 2 }],
    createdBy: admin._id,
  });
  await Slot.create({
    offering: offering._id,
    term: term._id,
    course: course._id,
    type: 'Lecture',
    groupNumber: 1,
    day: 'Sat',
    startTime: '08:30',
    endTime: '10:00',
    room: 'H14',
    maxCapacity: 25,
  });
  return offering;
}

describe('PATCH /api/courses/:id (req 20)', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    admin = await createUser('administrator');
    adminToken = (await login(admin)).accessToken;
    studentToken = (await login(await createUser('student'))).accessToken;

    terms.past = await addTerm('2020/2021', -400, -300);
    terms.upcoming = await addTerm('2030/2031', 300, 400);
  });

  after(async () => {
    await dropTestDb();
  });

  it('is for administrators only and rejects bad input', async () => {
    const course = await addCourse('TST 200');
    assertError(await api().patch(`/api/courses/${course._id}`).send({ name: 'X' }), 401);
    assertError(await patchCourse(course._id, { name: 'New name' }, studentToken), 403);
    assertError(await patchCourse('abc', { name: 'New name' }), 400, 'id must be a valid ObjectId');
    assertError(await patchCourse(newId(), { name: 'New name' }), 404, 'Course not found');
    assertError(await patchCourse(course._id, {}), 400, '"value" must have at least 1 key');
    assertError(await patchCourse(course._id, { courseType: 'lab' }), 400, /courseType/);
    // creditHours is calculated, never sent
    assertError(await patchCourse(course._id, { creditHours: 99 }), 400, /creditHours/);
  });

  it('changes only the fields sent', async () => {
    const base = await addCourse('TST 201');
    const course = await addCourse('TST 202', { prerequisites: [base._id] });

    const res = await patchCourse(course._id, { name: 'Renamed' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.course.name, 'Renamed');
    // Nothing else was reset: hours, credit hours and prerequisites are as before
    assert.equal(res.body.course.lectureHours, 2);
    assert.equal(res.body.course.labHours, 2);
    assert.equal(res.body.course.creditHours, 6);
    assert.deepEqual(res.body.course.prerequisites.map((p) => p.code), ['TST 201']);
    assert.deepEqual(res.body.offeringsToAdjust, []);
  });

  it('recalculates credit hours from the hours', async () => {
    const course = await addCourse('TST 203');
    const res = await patchCourse(course._id, { labHours: 0 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.course.creditHours, 4);
  });

  it('checks the university rules on the course as it would look after the update', async () => {
    const course = await addCourse('TST 204');
    // Semester 2 runs in Spring, so the course can't stop being offered in Spring
    assertError(
      await patchCourse(course._id, { offeringSeasons: ['Winter'] }),
      400,
      'Semester 2 for CSEN runs in Spring, but the course is not offered in Spring'
    );
    assertError(
      await patchCourse(course._id, { lectureHours: 0, tutorialHours: 0, labHours: 0 }),
      400,
      'A course needs at least one lecture, tutorial or lab hour'
    );
    // Nothing was saved
    assert.deepEqual((await Course.findById(course._id)).offeringSeasons, ['Spring']);
  });

  it('allows a new code only if no other course has it', async () => {
    await addCourse('TST 205');
    await addCourse('TST 206', { deletedAt: new Date() });
    const course = await addCourse('TST 207');

    assertError(await patchCourse(course._id, { code: 'TST 205' }), 409, 'Course TST 205 already exists');
    assertError(
      await patchCourse(course._id, { code: 'TST 206' }),
      409,
      'Course TST 206 belongs to a deleted course; create it again to bring it back'
    );

    const res = await patchCourse(course._id, { code: 'tst299' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.course.code, 'TST 299');
  });

  it('checks new prerequisites: they must exist, not be itself, and not create a loop', async () => {
    const first = await addCourse('TST 210');
    const second = await addCourse('TST 211', { prerequisites: [first._id] });
    await addCourse('TST 212', { deletedAt: new Date() });

    assertError(await patchCourse(first._id, { prerequisites: ['TST 999'] }), 400, 'Unknown prerequisite(s): TST 999');
    assertError(await patchCourse(first._id, { prerequisites: ['TST 212'] }), 400, 'Unknown prerequisite(s): TST 212');
    assertError(await patchCourse(first._id, { prerequisites: ['TST 210'] }), 400, 'A course cannot be its own prerequisite');
    // TST 211 already needs TST 210, so TST 210 can't need TST 211
    assertError(
      await patchCourse(first._id, { prerequisites: ['TST 211'] }),
      400,
      'Prerequisite loop: TST 210 -> TST 211 -> TST 210'
    );

    // An empty list removes them all
    const res = await patchCourse(second._id, { prerequisites: [] });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.course.prerequisites, []);
  });

  it('can\'t update a deleted course', async () => {
    const course = await addCourse('TST 220', { deletedAt: new Date() });
    assertError(await patchCourse(course._id, { name: 'Back?' }), 404, 'Course not found');
  });

  it('lets only a humanities course run in both Winter and Spring', async () => {
    const elective = await addCourse('TST 240', { courseType: 'elective', recommendedFor: [{ major: 'CSEN' }], offeringSeasons: ['Winter'] });
    assertError(await patchCourse(elective._id, { offeringSeasons: ['Winter', 'Spring'] }), 400, /not both.*Only humanities courses run in both/);
    // Summer (retakes) still goes with either season
    assert.equal((await patchCourse(elective._id, { offeringSeasons: ['Winter', 'Summer'] })).status, 200);

    const core = await addCourse('TST 241'); // core, CSEN semester 2, Spring
    assertError(await patchCourse(core._id, { offeringSeasons: ['Winter', 'Spring'] }), 400, /not both/);

    const huma = await addCourse('TST 242', { courseType: 'huma', recommendedFor: [{ major: 'CSEN' }, { major: 'DMET' }], offeringSeasons: ['Winter'] });
    const res = await patchCourse(huma._id, { offeringSeasons: ['Winter', 'Spring'] });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.course.offeringSeasons, ['Winter', 'Spring']);
    // and its semesters may mix odd and even
    const mixed = await patchCourse(huma._id, { recommendedFor: [{ major: 'CSEN', semester: 4 }, { major: 'DMET', semester: 5 }] });
    assert.equal(mixed.status, 200, mixed.text);

    // a humanities course that runs in both cannot become an elective as it is
    assertError(await patchCourse(huma._id, { courseType: 'elective' }), 400, /not both/);
  });

  it('refuses new hours until the upcoming offerings match them; past offerings do not count', async () => {
    const course = await addCourse('TST 230', { tutorialHours: 0, labHours: 0, creditHours: 2 });
    await addOffering(course, terms.past);
    const upcoming = await addOffering(course, terms.upcoming);
    const lecture = await Slot.findOne({ offering: upcoming._id }).lean();

    // 4 lecture hours = 2 lectures a week, but the upcoming offering has 1: asked before saving
    const check = await api()
      .get(`/api/courses/${course._id}/offerings-to-adjust?lectureHours=4`)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(check.status, 200, check.text);
    assert.equal(check.body.offeringsToAdjust.length, 1);
    const [entry] = check.body.offeringsToAdjust;
    assert.equal(entry.offeringId, String(upcoming._id));
    assert.equal(entry.term, 'Spring 2030/2031');
    assert.equal(entry.timing, 'upcoming');
    assert.ok(entry.changesNeeded.some((c) => c.type === 'Lecture' && c.change === 'add'), JSON.stringify(entry.changesNeeded));

    // the update is refused and nothing is saved
    assertError(await patchCourse(course._id, { lectureHours: 4 }), 409, /don't match its offering in Spring 2030\/2031/);
    assert.equal((await Course.findById(course._id)).lectureHours, 2);
    assert.equal(await Slot.countDocuments({ offering: upcoming._id }), 1);

    // other fields are still free to change
    assert.equal((await patchCourse(course._id, { name: 'Renamed' })).status, 200);

    // once the offering has its second lecture, the same update goes through
    const { _id, ...second } = lecture;
    await Slot.create({ ...second, day: lecture.day === 'Mon' ? 'Tue' : 'Mon', room: 'TSTROOM2' });
    const res = await patchCourse(course._id, { lectureHours: 4 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.course.creditHours, 4);
    assert.deepEqual(res.body.offeringsToAdjust, []);
  });
});
