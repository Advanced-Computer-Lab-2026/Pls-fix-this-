// API tests for PATCH /api/extra-hours-requests/:id/decision (req 87: the Coordinator approves or
// rejects an extra-hours request with a response note). Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login, updateUser } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/extra-hours-requests';

const users = {};
const tokens = {};

const decide = (id, body, who = 'coordinator') => {
  const req = api().patch(`${URL}/${id}/decision`).send(body);
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

// A pending request for 3 hours (CSEN 401 repeated, 2 h; MATH 203 new, 1 h) = EGP 2,800
async function pendingRequest(student, extra = {}) {
  return ExtraHoursRequest.create({
    student: student._id,
    requestedBy: users.advisor._id,
    term: new mongoose.Types.ObjectId(),
    courses: [
      { course: new mongoose.Types.ObjectId(), courseCode: 'CSEN 401', courseName: 'Algorithms', creditHours: 2, isRepeated: true },
      { course: new mongoose.Types.ObjectId(), courseCode: 'MATH 203', courseName: 'Maths', creditHours: 1, isRepeated: false },
    ],
    eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false },
    statusHistory: [{ status: 'Pending', actor: { userId: users.advisor._id, name: 'Hoda Advisor', role: 'advisor' } }],
    ...extra,
  });
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  const advising = (studentId) =>
    createUser('student', { studentType: 'advising', advisorId: users.advisor._id, studentId, currentSemester: 5 });
  users.omar = await advising('58-1001');
  users.sara = await advising('58-1002');
  users.ali = await advising('58-1003');
  users.nour = await advising('58-1004');

  for (const who of ['coordinator', 'advisor', 'omar']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 87: approve an extra-hours request', () => {
  let request;
  before(async () => {
    request = await pendingRequest(users.omar);
  });

  it('approves with a note and makes the request Awaiting Payment Choice', SLOW, async () => {
    const res = await decide(request._id, { decision: 'Approved', note: 'Approved for graduation plan' });
    assertOk(res);
    const data = res.body.data;
    assert.equal(data.decision, 'Approved');
    assert.equal(data.decisionNote, 'Approved for graduation plan');
    assert.equal(data.decidedBy.name, 'Mona Coordinator');
    assert.ok(Date.parse(data.decidedAt));
    assert.equal(data.settlementStatus, 'awaiting_payment_choice');
    // Approval alone does not choose a payment option or activate anything
    assert.equal(data.settlementOption, null);
    assert.equal(data.cost.total, 2800);
    assert.equal(data.eligibility.eligible, true);
    assert.deepEqual(data.statusHistory.map((h) => h.status), ['Pending', 'Approved', 'awaiting_payment_choice']);
    assert.equal(data.statusHistory[1].note, 'Approved for graduation plan');
  });

  it('notifies the student', SLOW, async () => {
    const res = await api().get('/api/notifications').set('Authorization', `Bearer ${tokens.omar}`);
    assertOk(res);
    const [notification] = res.body.notifications;
    assert.equal(notification.title, 'Extra-hours request approved');
    assert.match(notification.message, /3 extra credit hours was approved.*Approved for graduation plan/);
  });

  it('shows the student as Awaiting Payment Choice in the workflow status', SLOW, async () => {
    const res = await api().get(`/api/students/${users.omar._id}`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assertOk(res);
    assert.equal(res.body.data.workflowStatus, 'Awaiting Payment Choice');
  });

  it('cannot be decided twice', SLOW, async () => {
    assertError(await decide(request._id, { decision: 'Rejected', note: 'Changed my mind' }), 409, 'This request is already approved');
  });
});

describe('req 87: reject an extra-hours request', () => {
  it('rejects with a note, without a settlement status, and notifies the student', SLOW, async () => {
    const request = await pendingRequest(users.sara);
    const res = await decide(request._id, { decision: 'Rejected', note: 'Not needed this term' });
    assertOk(res);
    assert.equal(res.body.data.decision, 'Rejected');
    assert.equal(res.body.data.decisionNote, 'Not needed this term');
    assert.equal(res.body.data.settlementStatus, null);
    assert.deepEqual(res.body.data.statusHistory.map((h) => h.status), ['Pending', 'Rejected']);

    const notification = await Notification.findOne({ user: users.sara._id }).lean();
    assert.equal(notification.title, 'Extra-hours request rejected');
    assert.match(notification.message, /Not needed this term/);
  });
});

describe('req 87: approval re-checks eligibility', () => {
  it('refuses to approve when the student is now on probation, and the request stays pending', SLOW, async () => {
    const request = await pendingRequest(users.ali);
    await updateUser(users.ali, { academicStanding: 'probation' });

    assertError(await decide(request._id, { decision: 'Approved', note: 'OK' }), 409,
      /not eligible.*Probation students cannot receive extra hours/);
    const stored = await ExtraHoursRequest.findById(request._id).lean();
    assert.equal(stored.decision, 'Pending');
    assert.equal(await Notification.countDocuments({ user: users.ali._id }), 0);

    // The Coordinator can still reject it
    assertOk(await decide(request._id, { decision: 'Rejected', note: 'Student is on probation' }));
  });
});

describe('req 87: errors', () => {
  it('cannot decide a withdrawn request', SLOW, async () => {
    const request = await pendingRequest(users.nour, { decision: 'Withdrawn' });
    assertError(await decide(request._id, { decision: 'Approved', note: 'OK' }), 409, 'This request is already withdrawn');
  });

  it('answers 404 for an unknown request and 400 for a malformed id', SLOW, async () => {
    assertError(await decide(new mongoose.Types.ObjectId(), { decision: 'Approved', note: 'OK' }), 404,
      'Extra-hours request not found');
    assertError(await decide('not-an-id', { decision: 'Approved', note: 'OK' }), 400);
  });

  it('requires a decision of Approved or Rejected and a note', SLOW, async () => {
    const id = new mongoose.Types.ObjectId();
    assertError(await decide(id, { decision: 'Approved' }), 400);
    assertError(await decide(id, { decision: 'Approved', note: '   ' }), 400);
    assertError(await decide(id, { decision: 'Paid', note: 'OK' }), 400);
  });

  it('is only for Coordinators', SLOW, async () => {
    const request = await pendingRequest(users.nour);
    assertError(await decide(request._id, { decision: 'Approved', note: 'OK' }, 'advisor'), 403);
    assertError(await decide(request._id, { decision: 'Approved', note: 'OK' }, 'omar'), 403);
    assertError(await decide(request._id, { decision: 'Approved', note: 'OK' }, null), 401);
  });
});