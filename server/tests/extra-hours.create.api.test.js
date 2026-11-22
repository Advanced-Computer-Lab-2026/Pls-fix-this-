// API tests for POST /api/extra-hours-requests (req 83: an Advisor requests extra credit hours).
// Run against Timeplex_test, with real catalogue courses and academic records.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import Course from '../src/modules/courses/courses.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/extra-hours-requests';

const users = {};
const tokens = {};
const courses = {};
const terms = {};

// termId is the current term unless the body names one (or sets it to undefined)
const post = (body, who = 'advisor') => {
  const req = api().post(URL).send({ termId: String(terms.current._id), ...body });
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};
const ids = (...codes) => codes.map((code) => String(courses[code]._id));

function assertCreated(res) {
  assert.equal(res.status, 201, `expected 201 but got ${res.status}: ${res.text}`);
}

async function createCourse(code, creditHours, semester, extra = {}) {
  courses[code] = await Course.create({
    code,
    name: `${code} name`,
    creditHours,
    courseType: 'core',
    faculty: 'MET',
    recommendedFor: [{ major: 'CSEN', semester }],
    ...extra,
  });
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.otherAdvisor = await createUser('advisor', { inAdvisingSystem: true });

  // A term running now and one that ended last year
  const DAY = 24 * 60 * 60 * 1000;
  const termDates = (startOffset) => {
    const at = (days) => new Date(Date.now() + (startOffset + days) * DAY);
    return {
      startDate: at(0), endDate: at(120), teachingStartDate: at(7), teachingEndDate: at(110),
      registrationStartDate: at(-14), registrationEndDate: at(5), advisingDeadline: at(10), swapDeadline: at(14),
    };
  };
  terms.current = await AcademicTerm.create({ academicYear: '2026/2027', season: 'Winter', ...termDates(-30) });
  terms.ended = await AcademicTerm.create({ academicYear: '2025/2026', season: 'Winter', ...termDates(-400) });

  // The CSEN curriculum ends in semester 10, so semesters 9 and later are "graduating within one year"
  await createCourse('CSEN 102', 2, 1);
  await createCourse('CSEN 401', 2, 4);
  await createCourse('CSEN 501', 4, 5);
  await createCourse('CSEN 702', 4, 7);
  await createCourse('MATH 203', 1, 2);
  await createCourse('CSEN 1001', 2, 10);
  await createCourse('DMET 999', 2, 6, { deletedAt: new Date() });

  const advising = (studentId, currentSemester, extra = {}) =>
    createUser('student', { studentType: 'advising', advisorId: users.advisor._id, studentId, currentSemester, ...extra });
  users.omar = await advising('58-1001', 5, { fullName: 'Omar' });
  users.sara = await advising('58-1002', 5);
  users.grad = await advising('58-1003', 9);
  users.probation = await advising('58-1004', 5, { academicStanding: 'probation' });
  users.checks = await advising('58-1005', 5);
  users.othersStudent = await createUser('student', {
    studentType: 'advising', advisorId: users.otherAdvisor._id, studentId: '58-2001', currentSemester: 5,
  });
  users.normal = await createUser('student', { studentId: '58-3001' });

  // Omar failed CSEN 401 (so it is repeated) and passed CSEN 102
  const entry = (code, grade) => ({
    course: courses[code]._id, courseCode: code, courseName: `${code} name`,
    creditHours: courses[code].creditHours, academicYear: '2025/2026', season: 'Winter', grade,
  });
  for (const student of [users.omar, users.checks]) {
    await AcademicRecord.create({
      student: student._id, studentId: student.studentId, entries: [entry('CSEN 401', 'FF'), entry('CSEN 102', 'B')],
    });
  }

  for (const who of ['coordinator', 'advisor', 'otherAdvisor']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 83: an Advisor requests extra hours', () => {
  it('creates a pending request with repeated/new pricing and the eligibility checks', SLOW, async () => {
    const res = await post({ studentId: '58-1001', courses: ids('CSEN 401', 'MATH 203'), requestedHours: 3 });
    assertCreated(res);
    const request = res.body.data;
    assert.equal(request.student.studentId, '58-1001');
    assert.equal(request.requestedBy.fullName, 'Hoda Advisor');
    assert.deepEqual(request.term, { id: String(terms.current._id), name: 'Winter 2026/2027' });
    assert.deepEqual(request.courses.map((c) => [c.courseCode, c.creditHours, c.isRepeated]), [
      ['CSEN 401', 2, true],
      ['MATH 203', 1, false],
    ]);
    assert.equal(request.requestedHours, 3);
    assert.deepEqual(request.cost.items.map((i) => [i.pricePerHour, i.subtotal]), [[1000, 2000], [800, 800]]);
    assert.equal(request.cost.total, 2800);
    assert.equal(request.eligibility.standardAllowance, 30);
    assert.equal(request.eligibility.graduatingWithinYear, false);
    assert.equal(request.eligibility.totalHours, 33);
    assert.equal(request.eligibility.eligible, true);
    assert.equal(request.decision, 'Pending');
    assert.equal(request.settlementStatus, null);
    assert.deepEqual(request.statusHistory.map((h) => [h.status, h.actor.name, h.actor.role]), [['Pending', 'Hoda Advisor', 'advisor']]);
  });

  it('notifies the Coordinator that the request waits for a decision (req 120)', SLOW, async () => {
    const [note] = await Notification.find({ user: users.coordinator._id }).lean();
    assert.equal(note.title, 'Extra-hours request awaiting decision');
    assert.equal(note.message, '3 credit hours were requested for Omar (58-1001). The request is waiting for your decision.');
  });

  it('shows up in the Coordinator\'s list (req 84)', SLOW, async () => {
    const res = await api().get(`${URL}?studentId=58-1001`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 1);
    assert.equal(res.body.data[0].cost.total, 2800);
  });

  it('allows only one pending request per student', SLOW, async () => {
    assertError(await post({ studentId: '58-1001', courses: ids('CSEN 501'), requestedHours: 4 }), 409,
      'This student already has a pending extra-hours request');
  });

  it('allows at most 3 extra hours for a student not graduating within one year', SLOW, async () => {
    assertError(await post({ studentId: '58-1002', courses: ids('CSEN 501'), requestedHours: 4 }), 400,
      /not eligible.*at most 3 hours above the allowance/);
  });

  it('lets a graduating student go up to 34 total hours, but not above', SLOW, async () => {
    // Semester 9: allowance 24, so 10 extra hours reach 34 and 11 exceed it
    assertError(await post({ studentId: '58-1003', courses: ids('CSEN 501', 'CSEN 702', 'CSEN 401', 'MATH 203'), requestedHours: 11 }), 400,
      /Total hours may not exceed 34/);
    const res = await post({ studentId: '58-1003', courses: ids('CSEN 501', 'CSEN 702', 'CSEN 401'), requestedHours: 10 });
    assertCreated(res);
    assert.equal(res.body.data.eligibility.graduatingWithinYear, true);
    assert.equal(res.body.data.eligibility.totalHours, 34);
  });

  it('refuses any extra hours for a probation student', SLOW, async () => {
    assertError(await post({ studentId: '58-1004', courses: ids('MATH 203'), requestedHours: 1 }), 400,
      /Probation students cannot receive extra hours/);
  });

  it('refuses passed or removed courses and a requestedHours that does not match the courses', SLOW, async () => {
    assertError(await post({ studentId: '58-1005', courses: ids('CSEN 102'), requestedHours: 2 }), 400, 'CSEN 102 is already passed');
    assertError(await post({ studentId: '58-1005', courses: ids('DMET 999'), requestedHours: 2 }), 400,
      'DMET 999 has been removed from the catalogue');
    assertError(await post({ studentId: '58-1005', courses: ids('MATH 203'), requestedHours: 2 }), 400,
      'requestedHours (2) must equal the credit hours of the chosen courses (1)');
    assertError(await post({ studentId: '58-1005', courses: [String(new mongoose.Types.ObjectId())], requestedHours: 1 }), 404,
      'One or more courses were not found');
  });

  it('is only for the student\'s own Advisor, and only for advising students', SLOW, async () => {
    assertError(await post({ studentId: '58-2001', courses: ids('MATH 203'), requestedHours: 1 }), 403);
    assertError(await post({ studentId: '58-3001', courses: ids('MATH 203'), requestedHours: 1 }), 404, 'Advising student not found');
    assertError(await post({ studentId: '99-9999', courses: ids('MATH 203'), requestedHours: 1 }), 404, 'Advising student not found');
    assertError(await post({ studentId: '58-1005', courses: ids('MATH 203'), requestedHours: 1 }, 'coordinator'), 403);
    assertError(await post({ studentId: '58-1005', courses: ids('MATH 203'), requestedHours: 1 }, null), 401);
  });

  it('validates the body', SLOW, async () => {
    assertError(await post({ studentId: '58-1005', courses: [], requestedHours: 1 }), 400);
    assertError(await post({ studentId: '58-1005', courses: ids('MATH 203', 'MATH 203'), requestedHours: 2 }), 400);
    assertError(await post({ studentId: 'abc', courses: ids('MATH 203'), requestedHours: 1 }), 400);
    assertError(await post({ studentId: '58-1005', courses: ids('MATH 203') }), 400);
    assertError(await post({ studentId: '58-1005', termId: undefined, courses: ids('MATH 203'), requestedHours: 1 }), 400, /termId/);
    assertError(await post({ studentId: '58-1005', termId: 'abc', courses: ids('MATH 203'), requestedHours: 1 }), 400, /termId/);
  });
});

describe('req 83: the academic term of the request', () => {
  it('refuses an unknown term or one that has ended', SLOW, async () => {
    assertError(await post({ studentId: '58-1005', termId: String(new mongoose.Types.ObjectId()), courses: ids('MATH 203'), requestedHours: 1 }),
      404, 'Academic term not found');
    assertError(await post({ studentId: '58-1005', termId: String(terms.ended._id), courses: ids('MATH 203'), requestedHours: 1 }),
      400, 'Winter 2025/2026 has ended; extra hours can only be requested for a current or upcoming term');
  });

  it('lets the Coordinator list the requests of one term', SLOW, async () => {
    const get = (termId) => api().get(`${URL}?termId=${termId}`).set('Authorization', `Bearer ${tokens.coordinator}`);
    const current = await get(terms.current._id);
    assert.equal(current.status, 200);
    assert.ok(current.body.data.length > 0);
    assert.ok(current.body.data.every((row) => row.term.name === 'Winter 2026/2027'));
    assert.equal((await get(terms.ended._id)).body.data.length, 0);
    assertError(await get('abc'), 400);
  });
});
