// API tests for req 95 (status and decision history of an extra-hours request, for the student,
// their Advisor and Coordinators) and req 96 (the Advisor withdraws a request before the
// Coordinator decides). Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login, updateUser } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/extra-hours-requests';

const users = {};
const tokens = {};
const requests = {};

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${tokens[who]}`) : request);
const history = (id, who) => as(api().get(`${URL}/${id}/history`), who);
const mine = (who) => as(api().get(`${URL}/mine`), who);
const withdraw = (id, who) => as(api().patch(`${URL}/${id}/withdraw`), who);

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

async function pending(student, advisor) {
  return ExtraHoursRequest.create({
    student: student._id,
    requestedBy: advisor._id,
    term: new mongoose.Types.ObjectId(),
    courses: [{ course: new mongoose.Types.ObjectId(), courseCode: 'MATH 203', courseName: 'Maths', creditHours: 2, isRepeated: false }],
    eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false },
    statusHistory: [{ status: 'Pending', actor: { userId: advisor._id, name: advisor.fullName, email: advisor.gucEmail, role: 'advisor' } }],
  });
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.administrator = await createUser('administrator');
  users.hoda = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.karim = await createUser('advisor', { fullName: 'Karim Advisor', inAdvisingSystem: true });
  const advising = (studentId, advisor) =>
    createUser('student', { studentType: 'advising', advisorId: advisor._id, studentId, currentSemester: 5 });
  users.omar = await advising('58-1001', users.hoda);
  users.sara = await advising('58-1002', users.karim);
  users.ali = await advising('58-1003', users.karim);

  for (const who of ['coordinator', 'administrator', 'hoda', 'karim', 'omar', 'sara']) {
    tokens[who] = (await login(users[who])).accessToken;
  }

  // Omar's request goes through the real approval (req 87), then Team 1 records the payment
  requests.omar = await pending(users.omar, users.hoda);
  const approve = await as(api().patch(`${URL}/${requests.omar._id}/decision`), 'coordinator')
    .send({ decision: 'Approved', note: 'Needed to graduate' });
  assertOk(approve);
  await ExtraHoursRequest.updateOne(
    { _id: requests.omar._id },
    { $set: { settlementOption: 'pay_now', settlementStatus: 'paid' }, $push: { statusHistory: { status: 'paid' } } }
  );

  requests.sara = await pending(users.sara, users.karim);
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 95: status and decision history', () => {
  it('shows the student every step, oldest first, with readable names', SLOW, async () => {
    const res = await history(requests.omar._id, 'omar');
    assertOk(res);
    const data = res.body.data;
    assert.equal(data.student.studentId, '58-1001');
    assert.equal(data.decision, 'Approved');
    assert.equal(data.decisionNote, 'Needed to graduate');
    assert.equal(data.currentStatus, 'Paid');
    assert.deepEqual(data.history.map((h) => h.label), ['Pending', 'Approved', 'Awaiting Payment Choice', 'Paid']);
    assert.deepEqual(data.history[1].by, { fullName: 'Mona Coordinator', role: 'coordinator' });
    assert.equal(data.history[1].note, 'Needed to graduate');
  });

  it('never shows staff emails', SLOW, async () => {
    const res = await history(requests.omar._id, 'omar');
    assert.doesNotMatch(res.text, /@guc\.edu\.eg/);
  });

  it('is open to the submitting Advisor and to Coordinators', SLOW, async () => {
    assertOk(await history(requests.omar._id, 'hoda'));
    assertOk(await history(requests.omar._id, 'coordinator'));
  });

  it('is closed to other students and other Advisors', SLOW, async () => {
    assertError(await history(requests.omar._id, 'sara'), 403);
    assertError(await history(requests.omar._id, 'karim'), 403);
    assertError(await history(requests.omar._id, 'administrator'), 403);
    assertError(await history(requests.omar._id, null), 401);
  });

  it('answers 404 for an unknown request and 400 for a malformed id', SLOW, async () => {
    assertError(await history(new mongoose.Types.ObjectId(), 'coordinator'), 404, 'Extra-hours request not found');
    assertError(await history('abc', 'coordinator'), 400);
  });

  it('lists a student\'s own requests and an Advisor\'s requests (to find the history)', SLOW, async () => {
    const omar = await mine('omar');
    assertOk(omar);
    assert.deepEqual(omar.body.data.map((r) => [r.student.studentId, r.currentStatus]), [['58-1001', 'Paid']]);
    // The courses are listed too (the advisor's tab in the UI shows their codes)
    assert.deepEqual(omar.body.data[0].courses.map((c) => [c.courseCode, c.creditHours]), [['MATH 203', 2]]);
    assert.equal(omar.body.data[0].settlementStatus, 'paid');
    const karim = await mine('karim');
    assert.deepEqual(karim.body.data.map((r) => r.student.studentId), ['58-1002']);
    assertError(await mine('coordinator'), 403);
  });

  it('opens to a newly assigned advisor of the student', SLOW, async () => {
    await updateUser(users.omar, { advisorId: users.karim._id });
    assertOk(await history(requests.omar._id, 'karim'));
    // ...and the Advisor who submitted it can still see it
    assertOk(await history(requests.omar._id, 'hoda'));
    await updateUser(users.omar, { advisorId: users.hoda._id });
  });
});

describe('req 96: the Advisor withdraws a request before the Coordinator decides', () => {
  it('withdraws a pending request and records it in the history', SLOW, async () => {
    const res = await withdraw(requests.sara._id, 'karim');
    assertOk(res);
    assert.equal(res.body.data.decision, 'Withdrawn');
    assert.equal(res.body.data.currentStatus, 'Withdrawn');
    assert.deepEqual(res.body.data.history.map((h) => h.label), ['Pending', 'Withdrawn']);
    assert.deepEqual(res.body.data.history[1].by, { fullName: 'Karim Advisor', role: 'advisor' });
  });

  it('cannot withdraw twice', SLOW, async () => {
    assertError(await withdraw(requests.sara._id, 'karim'), 409, 'This request is already withdrawn and cannot be withdrawn');
  });

  it('cannot withdraw an approved request: that is the cancellation or refund flow', SLOW, async () => {
    assertError(await withdraw(requests.omar._id, 'hoda'), 409,
      'An approved request cannot be withdrawn; use the cancellation or refund flow instead');
  });

  it('cannot withdraw a rejected request', SLOW, async () => {
    const request = await pending(users.ali, users.karim);
    assertOk(await as(api().patch(`${URL}/${request._id}/decision`), 'coordinator').send({ decision: 'Rejected', note: 'No' }));
    assertError(await withdraw(request._id, 'karim'), 409, 'This request is already rejected and cannot be withdrawn');
  });

  it('frees the student for a new request', SLOW, async () => {
    // Sara's only request is withdrawn, so a new one may be pending again
    const again = await pending(users.sara, users.karim);
    assertOk(await withdraw(again._id, 'karim'));
  });

  it('is only for the submitting or current Advisor', SLOW, async () => {
    const request = await pending(users.ali, users.karim);
    assertError(await withdraw(request._id, 'hoda'), 403);
    assertError(await withdraw(request._id, 'coordinator'), 403);
    assertError(await withdraw(request._id, 'sara'), 403);
    assertError(await withdraw(new mongoose.Types.ObjectId(), 'karim'), 404);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.decision, 'Pending');
  });

  it('a withdrawn request can no longer be decided by the Coordinator', SLOW, async () => {
    const res = await as(api().patch(`${URL}/${requests.sara._id}/decision`), 'coordinator')
      .send({ decision: 'Approved', note: 'OK' });
    assertError(res, 409, 'This request is already withdrawn');
  });
});
