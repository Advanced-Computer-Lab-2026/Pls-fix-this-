// API tests for exit-exam requests: an Advisor requests one (req 108), the Coordinator approves or
// rejects it (req 109), and Team 5's graduation plan asks hasApprovedExitExam (req 107).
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
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { hasApprovedExitExam } from '../src/modules/exit-exams/exit-exams.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/exit-exam-requests';

const users = {};
const tokens = {};
const courses = {};

const as = (req, who) => (who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req);
const body = (studentId, code, extra = {}) => ({
  studentId,
  courseId: String(courses[code]._id),
  reason: 'not_offered',
  explanation: `${code} is only offered in Winter, after the student's last term`,
  ...extra,
});
const post = (data, who = 'advisor') => as(api().post(URL).send(data), who);
const decide = (id, data, who = 'coordinator') => as(api().patch(`${URL}/${id}/decision`).send(data), who);

function assertStatus(res, status) {
  assert.equal(res.status, status, `expected ${status} but got ${res.status}: ${res.text}`);
}

async function createCourse(code, creditHours) {
  courses[code] = await Course.create({
    code, name: `${code} name`, creditHours, courseType: 'core', faculty: 'MET',
    recommendedFor: [{ major: 'CSEN', semester: 8 }],
  });
}

const entry = (code, grade) => ({
  course: courses[code]._id, courseCode: code, courseName: `${code} name`,
  creditHours: courses[code].creditHours, academicYear: '2025/2026', season: 'Winter', grade,
});
const record = (student, ...entries) => AcademicRecord.create({ student: student._id, studentId: student.studentId, entries });

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.otherAdvisor = await createUser('advisor', { inAdvisingSystem: true });

  await createCourse('CSEN 401', 4);
  await createCourse('CSEN 501', 4);
  await createCourse('CSEN 102', 2);

  const advising = (studentId, extra = {}) =>
    createUser('student', { studentType: 'advising', advisorId: users.advisor._id, studentId, currentSemester: 8, ...extra });
  // omar: one remaining failed course (CSEN 401) -> may get an exit exam
  users.omar = await advising('58-1001', { fullName: 'Omar' });
  await record(users.omar, entry('CSEN 401', 'F'), entry('CSEN 102', 'B'));
  // sara: two failed courses
  users.sara = await advising('58-1002');
  await record(users.sara, entry('CSEN 401', 'F'), entry('CSEN 501', 'FF'));
  // ali: nothing failed
  users.ali = await advising('58-1003');
  await record(users.ali, entry('CSEN 102', 'A'));
  // nour: one failed course; used for rejection
  users.nour = await advising('58-1004');
  await record(users.nour, entry('CSEN 501', 'FA'));
  // karim: one failed course when requested, a second one before the Coordinator decides
  users.karim = await advising('58-1005');
  await record(users.karim, entry('CSEN 401', 'F'));

  users.othersStudent = await createUser('student', {
    studentType: 'advising', advisorId: users.otherAdvisor._id, studentId: '58-2001', currentSemester: 8,
  });
  users.normal = await createUser('student', { studentId: '58-3001' });

  for (const who of ['coordinator', 'advisor', 'otherAdvisor', 'omar', 'nour', 'ali']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

const created = {};

describe('req 108: whether an exit exam can be requested, before the form is filled in', () => {
  const get = (query, who = 'advisor') => as(api().get(`${URL}/eligibility?${new URLSearchParams(query)}`), who);

  it('gives the one remaining failed course with its catalogue id', SLOW, async () => {
    const res = await get({ studentId: '58-1004' });
    assertStatus(res, 200);
    const { student, ...rest } = res.body.data;
    assert.equal(student.studentId, '58-1004');
    assert.deepEqual(rest, {
      remainingFailed: [{ courseCode: 'CSEN 501', courseName: 'CSEN 501 name', grade: 'FA' }],
      course: {
        id: String(courses['CSEN 501']._id), courseCode: 'CSEN 501', courseName: 'CSEN 501 name', creditHours: 4,
        grade: 'FA', lastAttempt: rest.course.lastAttempt,
      },
      canRequest: true,
      blockers: [],
    });
  });

  it('explains why not: two failed courses, none at all', SLOW, async () => {
    const rules = async (studentId) => {
      const { body } = await get({ studentId });
      assert.equal(body.data.canRequest, false);
      assert.equal(body.data.course, null);
      return body.data.blockers.map((b) => b.rule);
    };
    assert.deepEqual(await rules('58-1002'), ['oneFailedCourse']);
    assert.deepEqual(await rules('58-1003'), ['noFailedCourse']);
  });

  it('is only for the student\'s own Advisor, and checks the query', SLOW, async () => {
    assertError(await get({ studentId: '58-2001' }), 403);
    assertError(await get({ studentId: '58-1004' }, 'coordinator'), 403);
    assertError(await get({ studentId: '58-1004' }, null), 401);
    assertError(await get({ studentId: 'abc' }), 400, /studentId/);
  });
});

describe('req 108: an Advisor requests an exit exam', () => {
  it('creates a pending request that names the course and why it cannot be placed', SLOW, async () => {
    const res = await post(body('58-1001', 'CSEN 401'));
    assertStatus(res, 201);
    const request = res.body.data;
    created.omar = request.id;
    assert.equal(request.student.studentId, '58-1001');
    assert.equal(request.requestedBy.fullName, 'Hoda Advisor');
    assert.deepEqual(request.course, {
      id: String(courses['CSEN 401']._id), courseCode: 'CSEN 401', courseName: 'CSEN 401 name', creditHours: 4, failedGrade: 'F',
    });
    assert.equal(request.reason, 'not_offered');
    assert.equal(request.reasonLabel, 'The course is not offered in the next Winter, Spring or Summer term');
    assert.match(request.explanation, /only offered in Winter/);
    assert.equal(request.decision, 'Pending');
    assert.deepEqual(request.statusHistory.map((h) => [h.status, h.actor.name, h.actor.role]), [['Pending', 'Hoda Advisor', 'advisor']]);
  });

  it('notifies the Coordinator that the request waits for a decision (req 120)', SLOW, async () => {
    const [note] = await Notification.find({ user: users.coordinator._id }).lean();
    assert.equal(note.title, 'Exit-exam request awaiting decision');
    assert.equal(note.message, 'An exit exam was requested for Omar (58-1001) in CSEN 401. It is waiting for your decision.');
  });

  it('allows one pending request per student', SLOW, async () => {
    assertError(await post(body('58-1001', 'CSEN 401')), 409, 'This student already has a pending exit-exam request');
  });

  it('needs exactly one remaining failed course, and the request must be for it', SLOW, async () => {
    assertError(await post(body('58-1002', 'CSEN 401')), 400,
      'An exit exam is only possible when exactly one failed course remains; the student has 2 (CSEN 401, CSEN 501)');
    assertError(await post(body('58-1003', 'CSEN 102')), 400, 'The student has no remaining failed course');
    assertError(await post(body('58-1004', 'CSEN 401')), 400, "CSEN 401 is not the student's remaining failed course (CSEN 501 is)");
    assertError(await post({ ...body('58-1004', 'CSEN 401'), courseId: String(new mongoose.Types.ObjectId()) }), 404, 'Course not found');
  });

  it('is only for the student\'s own Advisor, and only for advising students', SLOW, async () => {
    assertError(await post(body('58-2001', 'CSEN 401')), 403, 'You can only request exit exams for your own advising students');
    assertError(await post(body('58-3001', 'CSEN 401')), 404, 'Advising student not found');
    assertError(await post(body('99-9999', 'CSEN 401')), 404, 'Advising student not found');
    assertError(await post(body('58-1004', 'CSEN 501'), 'coordinator'), 403);
    assertError(await post(body('58-1004', 'CSEN 501'), null), 401);
  });

  it('validates the body', SLOW, async () => {
    assertError(await post(body('58-1004', 'CSEN 501', { reason: 'bored' })), 400, /reason/);
    assertError(await post(body('58-1004', 'CSEN 501', { explanation: '   ' })), 400, /explanation/); // empty after trimming
    assertError(await post(body('58-1004', 'CSEN 501', { explanation: undefined })), 400, /explanation/);
    assertError(await post(body('58-1004', 'CSEN 501', { courseId: 'abc' })), 400, /courseId/);
    assertError(await post(body('abc', 'CSEN 501')), 400, /studentId/);
  });
});

describe('req 109: the Coordinator approves or rejects', () => {
  it('lists the requests to decide on, and opens one', SLOW, async () => {
    const list = await as(api().get(`${URL}?decision=Pending&studentId=58-10`), 'coordinator');
    assertStatus(list, 200);
    assert.deepEqual(list.body.data.map((r) => r.student.studentId), ['58-1001']);
    assert.equal(list.body.pagination.total, 1);
    const one = await as(api().get(`${URL}/${created.omar}`), 'coordinator');
    assertStatus(one, 200);
    assert.equal(one.body.data.course.courseCode, 'CSEN 401');
    assertError(await as(api().get(URL), 'advisor'), 403);
    assertError(await as(api().get(`${URL}/${new mongoose.Types.ObjectId()}`), 'coordinator'), 404, 'Exit-exam request not found');
  });

  it('approves with a note, records it and notifies the student and the Advisor', SLOW, async () => {
    assert.equal(await hasApprovedExitExam(users.omar._id, 'CSEN 401'), false);
    const res = await decide(created.omar, { decision: 'Approved', note: 'Not offered before graduation' });
    assertStatus(res, 200);
    const request = res.body.data;
    assert.equal(request.decision, 'Approved');
    assert.equal(request.decisionNote, 'Not offered before graduation');
    assert.equal(request.decidedBy.name, 'Mona Coordinator');
    assert.ok(request.decidedAt);
    assert.deepEqual(request.statusHistory.map((h) => h.status), ['Pending', 'Approved']);

    for (const user of [users.omar, users.advisor]) {
      const [note] = await Notification.find({ user: user._id }).lean();
      assert.equal(note.title, 'Exit-exam request approved');
      assert.match(note.message, /CSEN 401.*Note: Not offered before graduation/);
    }
  });

  it('lets Team 5\'s graduation plan see the approval (hasApprovedExitExam)', SLOW, async () => {
    assert.equal(await hasApprovedExitExam(users.omar._id, 'CSEN 401'), true);
    assert.equal(await hasApprovedExitExam(String(users.omar._id), String(courses['CSEN 401']._id)), true);
    assert.equal(await hasApprovedExitExam(users.omar._id, 'CSEN 501'), false);
    assert.equal(await hasApprovedExitExam(users.sara._id, 'CSEN 401'), false);
    assert.equal(await hasApprovedExitExam(null, 'CSEN 401'), false);
  });

  it('refuses a second request once the exit exam is approved', SLOW, async () => {
    assertError(await post(body('58-1001', 'CSEN 401')), 409, 'An exit exam for CSEN 401 is already approved for this student');
  });

  it('rejects with a note; the plan must then place the course', SLOW, async () => {
    const { body: { data } } = await post(body('58-1004', 'CSEN 501', { reason: 'no_valid_placement' }));
    const res = await decide(data.id, { decision: 'Rejected', note: 'CSEN 501 is offered in Spring' });
    assertStatus(res, 200);
    assert.equal(res.body.data.decision, 'Rejected');
    assert.equal(await hasApprovedExitExam(users.nour._id, 'CSEN 501'), false);
    const [note] = await Notification.find({ user: users.nour._id }).lean();
    assert.equal(note.title, 'Exit-exam request rejected');
    assert.match(note.message, /must be placed in a valid term/);
    // After a rejection the Advisor may submit a new request (e.g. with a better explanation)
    assertStatus(await post(body('58-1004', 'CSEN 501')), 201);
  });

  it('decides a request only once', SLOW, async () => {
    assertError(await decide(created.omar, { decision: 'Rejected', note: 'Changed my mind' }), 409, 'This request is already approved');
  });

  it('re-checks the record on approval', SLOW, async () => {
    const { body: { data } } = await post(body('58-1005', 'CSEN 401'));
    // Karim failed another course after the request was submitted
    await AcademicRecord.updateOne({ student: users.karim._id }, { $push: { entries: entry('CSEN 501', 'F') } });
    assertError(await decide(data.id, { decision: 'Approved', note: 'OK' }), 409,
      'The exit exam can no longer be approved: An exit exam is only possible when exactly one failed course remains; the student has 2 (CSEN 401, CSEN 501)');
    // Rejecting is still possible
    assertStatus(await decide(data.id, { decision: 'Rejected', note: 'Two failed courses now' }), 200);
  });

  it('is only for Coordinators, and validates the body', SLOW, async () => {
    const id = String(new mongoose.Types.ObjectId());
    assertError(await decide(created.omar, { decision: 'Approved', note: 'x' }, 'advisor'), 403);
    assertError(await decide(created.omar, { decision: 'Approved', note: 'x' }, null), 401);
    assertError(await decide(id, { decision: 'Approved', note: 'x' }), 404, 'Exit-exam request not found');
    assertError(await decide(created.omar, { decision: 'Pending', note: 'x' }), 400, /decision/);
    assertError(await decide(created.omar, { decision: 'Approved' }), 400, /note/);
    assertError(await decide('abc', { decision: 'Approved', note: 'x' }), 400);
  });
});

describe('req 115: the advising student sees the status and the Coordinator response', () => {
  const mine = (who) => as(api().get(`${URL}/mine`), who);

  it('shows an approved request with the Coordinator response and history', SLOW, async () => {
    const res = await mine('omar');
    assertStatus(res, 200);
    assert.equal(res.body.data.length, 1);
    const [request] = res.body.data;
    assert.equal(request.status, 'Approved');
    assert.deepEqual(request.course, { courseCode: 'CSEN 401', courseName: 'CSEN 401 name', creditHours: 4 });
    assert.deepEqual(request.requestedBy, { fullName: 'Hoda Advisor' });
    assert.equal(request.reasonLabel, 'The course is not offered in the next Winter, Spring or Summer term');
    assert.equal(request.coordinatorResponse.decision, 'Approved');
    assert.equal(request.coordinatorResponse.note, 'Not offered before graduation');
    assert.deepEqual(request.coordinatorResponse.decidedBy, { fullName: 'Mona Coordinator', role: 'coordinator' });
    assert.ok(request.coordinatorResponse.decidedAt);
    assert.deepEqual(request.history.map((h) => [h.status, h.by.fullName, h.by.role]), [
      ['Pending', 'Hoda Advisor', 'advisor'],
      ['Approved', 'Mona Coordinator', 'coordinator'],
    ]);
    assert.equal(request.history[1].note, 'Not offered before graduation');
    // Staff emails are not shown to students
    assert.doesNotMatch(JSON.stringify(request), /@/);
  });

  it('lists every request for the student, newest first; a pending one has no response yet', SLOW, async () => {
    const res = await mine('nour');
    assertStatus(res, 200);
    assert.deepEqual(res.body.data.map((r) => r.status), ['Pending', 'Rejected']);
    assert.equal(res.body.data[0].coordinatorResponse, null);
    assert.equal(res.body.data[1].coordinatorResponse.note, 'CSEN 501 is offered in Spring');
  });

  it("shows only the student's own requests", SLOW, async () => {
    const res = await mine('ali');
    assertStatus(res, 200);
    assert.deepEqual(res.body.data, []);
  });

  it("shows an Advisor their own students' requests, with the student", SLOW, async () => {
    const res = await mine('advisor');
    assertStatus(res, 200);
    assert.deepEqual(res.body.data.map((r) => [r.student.studentId, r.status]).sort(), [
      ['58-1001', 'Approved'], ['58-1004', 'Pending'], ['58-1004', 'Rejected'], ['58-1005', 'Rejected'],
    ]);
    const other = await mine('otherAdvisor');
    assert.deepEqual(other.body.data, []);
  });

  it('is only for students and Advisors', SLOW, async () => {
    assertError(await mine('coordinator'), 403);
    assertError(await mine(null), 401);
  });
});