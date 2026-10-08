// API tests for requirement 21, run against Timeplex_test: an Administrator deletes a course.
// Deleting is a soft delete: past offerings are kept as history, upcoming offerings without
// students are deleted with it, and an ongoing offering or assigned students block the delete.
//
// Terms, courses, offerings and slots are saved through their models, so the tests do not depend on
// the administrator endpoints that create them. Term dates are relative to today, so "past",
// "ongoing" and "upcoming" stay true whenever the suite runs.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { getCourseByCode } from '../src/modules/courses/courses.service.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;
const newId = () => String(new mongoose.Types.ObjectId());

let admin; // user document, for createdBy
let adminToken;
let studentToken;
const terms = {}; // past | ongoing | upcoming -> term document

const as = (token, method, url) => api()[method](url).set('Authorization', `Bearer ${token}`);
const deleteCourse = (id, token = adminToken) => as(token, 'delete', `/api/courses/${id}`);
const getCourse = (id) => as(adminToken, 'get', `/api/courses/${id}`);
const postCourse = (body) => as(adminToken, 'post', '/api/courses').send(body);

// A course body the create endpoint accepts
const courseBody = (code, overrides = {}) => ({
  code,
  name: `${code} course`,
  lectureHours: 2,
  courseType: 'elective',
  faculty: 'MET',
  recommendedFor: [{ major: 'CSEN' }],
  offeringSeasons: ['Winter'],
  ...overrides,
});

async function addCourse(code, overrides = {}) {
  assertTestDb();
  return Course.create({
    code,
    name: `${code} course`,
    lectureHours: 2,
    creditHours: 2,
    courseType: 'elective',
    faculty: 'MET',
    recommendedFor: [{ major: 'CSEN' }],
    offeringSeasons: ['Winter'],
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
    season: 'Winter',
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

// An offering of the course in the term, with one lecture slot holding `assigned` students
async function addOffering(course, term, { assigned = 0 } = {}) {
  assertTestDb();
  const offering = await CourseOffering.create({
    course: course._id,
    term: term._id,
    eligibleGroups: [{ major: 'CSEN', semester: 1 }],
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
    assignedCount: assigned,
  });
  return offering;
}

describe('DELETE /api/courses/:id (req 21)', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    admin = await createUser('administrator');
    adminToken = (await login(admin)).accessToken;
    studentToken = (await login(await createUser('student'))).accessToken;

    terms.past = await addTerm('2020/2021', -400, -300);
    terms.ongoing = await addTerm('2026/2027', -30, 60);
    terms.upcoming = await addTerm('2030/2031', 300, 400);
  });

  after(async () => {
    await dropTestDb();
  });

  it('is for administrators only and rejects bad ids', async () => {
    const course = await addCourse('TST 100');
    assertError(await api().delete(`/api/courses/${course._id}`), 401);
    assertError(await deleteCourse(course._id, studentToken), 403);
    assertError(await deleteCourse('abc'), 400, 'id must be a valid ObjectId');
    assertError(await deleteCourse(newId()), 404, 'Course not found');
  });

  it('deletes a course with no offerings and hides it everywhere', async () => {
    const course = await addCourse('TST 101');

    const res = await deleteCourse(course._id);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { message: 'TST 101 deleted', deletedOfferings: 0, removedFromPrerequisitesOf: [] });

    // Hidden from the catalogue, the details page and other modules
    assertError(await getCourse(course._id), 404, 'Course not found');
    const list = await as(adminToken, 'get', '/api/courses?search=tst 101');
    assert.deepEqual(list.body.courses, []);
    await assert.rejects(getCourseByCode('TST 101'), /Course TST 101 not found/);

    // Kept in the database (soft delete), and can't be deleted twice
    assert.ok((await Course.findById(course._id)).deletedAt);
    assertError(await deleteCourse(course._id), 404, 'Course not found');
  });

  it('removes the course from other courses\' prerequisites', async () => {
    const base = await addCourse('TST 110');
    const next = await addCourse('TST 111', { prerequisites: [base._id] });

    const res = await deleteCourse(base._id);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.removedFromPrerequisitesOf, ['TST 111']);
    assert.deepEqual((await Course.findById(next._id)).prerequisites, []);

    // A deleted course can't be used as a prerequisite
    assertError(
      await postCourse(courseBody('TST 112', { prerequisites: ['TST 110'] })),
      400,
      'Unknown prerequisite(s): TST 110'
    );
  });

  it('brings a deleted course back when it is created again', async () => {
    const course = await addCourse('TST 120');
    assert.equal((await deleteCourse(course._id)).status, 200);

    const res = await postCourse(courseBody('TST 120', { name: 'Back again', lectureHours: 4 }));
    assert.equal(res.status, 201, res.text);
    // Same course (same id, so past offerings stay linked), with the new data
    assert.equal(res.body.course._id, String(course._id));
    assert.equal(res.body.course.name, 'Back again');
    assert.equal(res.body.course.creditHours, 4);
    assert.equal(res.body.course.deletedAt, null);
    assert.equal((await getCourse(course._id)).status, 200);

    // Now it is active again, so creating it once more is a duplicate
    assertError(await postCourse(courseBody('TST 120')), 409, 'Course TST 120 already exists');
  });

  it('refuses while the course has an ongoing offering', async () => {
    const course = await addCourse('TST 130');
    await addOffering(course, terms.ongoing);

    assertError(
      await deleteCourse(course._id),
      409,
      'TST 130 has an ongoing offering in Winter 2026/2027 and can\'t be deleted'
    );
    assert.equal((await getCourse(course._id)).status, 200);
  });

  it('deletes upcoming offerings without students and keeps past offerings', async () => {
    const course = await addCourse('TST 140');
    const past = await addOffering(course, terms.past, { assigned: 12 });
    const upcoming = await addOffering(course, terms.upcoming);

    const res = await deleteCourse(course._id);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.deletedOfferings, 1);

    // The upcoming offering and its slots are gone
    assert.equal(await CourseOffering.findById(upcoming._id), null);
    assert.equal(await Slot.countDocuments({ offering: upcoming._id }), 0);

    // The past offering is kept, still pointing at the (soft-deleted) course
    const kept = await CourseOffering.findById(past._id).populate('course', 'code');
    assert.equal(kept.course.code, 'TST 140');
    assert.equal(await Slot.countDocuments({ offering: past._id }), 1);
  });

  it('refuses when an upcoming offering has assigned students, and deletes nothing', async () => {
    const course = await addCourse('TST 150');
    const free = await addOffering(course, terms.upcoming);
    const otherTerm = await addTerm('2031/2032', 500, 600);
    const busy = await addOffering(course, otherTerm, { assigned: 3 });

    assertError(
      await deleteCourse(course._id),
      409,
      'TST 150 has assigned students in its Winter 2031/2032 offering(s). Reassign or remove them first'
    );

    // Nothing was deleted: both offerings and the course are still there
    assert.ok(await CourseOffering.findById(free._id));
    assert.ok(await CourseOffering.findById(busy._id));
    assert.equal((await getCourse(course._id)).status, 200);
  });
});
