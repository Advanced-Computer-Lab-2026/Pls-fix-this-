// API tests for GET /api/extra-hours-requests (req 84: view all, req 85: search by student ID).
// Run against Timeplex_test. Requests are inserted directly because creating them is req 83.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/extra-hours-requests';

const users = {};
const tokens = {};
const requests = {};

const get = (path = '', who = 'coordinator') => {
  const req = api().get(`${URL}${path}`);
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

const snapshot = { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false };
const course = (code, creditHours, isRepeated) => ({
  course: new mongoose.Types.ObjectId(),
  courseCode: code,
  courseName: `${code} name`,
  creditHours,
  isRepeated,
});

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  const advising = { studentType: 'advising', advisorId: undefined };
  users.omar = await createUser('student', { ...advising, fullName: 'Omar', studentId: '58-1001' });
  users.sara = await createUser('student', { ...advising, fullName: 'Sara', studentId: '58-1002' });
  users.ali = await createUser('student', { ...advising, fullName: 'Ali', studentId: '61-2001' });

  const base = { requestedBy: users.advisor._id, term: new mongoose.Types.ObjectId(), eligibilitySnapshot: snapshot };
  requests.omar = await ExtraHoursRequest.create({
    ...base,
    student: users.omar._id,
    courses: [course('CSEN 401', 2, true), course('MATH 203', 1, false)],
  });
  requests.sara = await ExtraHoursRequest.create({
    ...base,
    student: users.sara._id,
    courses: [course('CSEN 501', 4, false)],
    decision: 'Approved',
    decisionNote: 'OK',
    settlementStatus: 'awaiting_payment_choice',
    statusHistory: [{ status: 'Pending' }, { status: 'Approved', note: 'OK' }],
  });
  requests.ali = await ExtraHoursRequest.create({ ...base, student: users.ali._id, courses: [course('DMET 502', 2, false)] });

  for (const who of ['coordinator', 'advisor', 'omar']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 84: Coordinator views all extra-hours requests', () => {
  it('lists every request, newest first, with paging', SLOW, async () => {
    const res = await get();
    assertOk(res);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.data.map((r) => r.student.studentId), ['61-2001', '58-1002', '58-1001']);
    assert.deepEqual(res.body.pagination, { page: 1, limit: 20, total: 3, totalPages: 1 });
  });

  it('shows student, advisor, courses, hours, eligibility, itemized cost, decision, settlement and date', SLOW, async () => {
    const res = await get();
    const row = res.body.data.find((r) => r.student.studentId === '58-1001');
    assert.deepEqual(row.student, {
      id: String(users.omar._id), fullName: 'Omar', gucEmail: users.omar.gucEmail, studentId: '58-1001',
    });
    assert.equal(row.requestedBy.fullName, 'Hoda Advisor');
    assert.deepEqual(row.courses.map((c) => c.courseCode), ['CSEN 401', 'MATH 203']);
    assert.equal(row.requestedHours, 3);
    assert.equal(row.eligibility.eligible, true);
    assert.equal(row.eligibility.totalHours, 33);
    assert.deepEqual(row.cost.items.map((i) => i.subtotal), [2000, 800]);
    assert.equal(row.cost.total, 2800);
    assert.equal(row.decision, 'Pending');
    assert.equal(row.settlementStatus, null);
    assert.ok(Date.parse(row.submittedAt));
  });

  it('pages the results', SLOW, async () => {
    const res = await get('?limit=2&page=2');
    assertOk(res);
    assert.equal(res.body.data.length, 1);
    assert.deepEqual(res.body.pagination, { page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('opens one request with its decision note and status history', SLOW, async () => {
    const res = await get(`/${requests.sara._id}`);
    assertOk(res);
    assert.equal(res.body.data.decision, 'Approved');
    assert.equal(res.body.data.decisionNote, 'OK');
    assert.equal(res.body.data.settlementStatus, 'awaiting_payment_choice');
    assert.deepEqual(res.body.data.statusHistory.map((h) => h.status), ['Pending', 'Approved']);
    assert.equal(res.body.data.cost.total, 3200);
  });

  it('answers 404 for an unknown id and 400 for a malformed one', SLOW, async () => {
    assertError(await get(`/${new mongoose.Types.ObjectId()}`), 404, 'Extra-hours request not found');
    assertError(await get('/not-an-id'), 400);
  });

  it('is only for Coordinators', SLOW, async () => {
    assertError(await get('', null), 401);
    assertError(await get('', 'advisor'), 403);
    assertError(await get('', 'omar'), 403);
  });
});

describe('req 85: Coordinator searches extra-hours requests by student ID', () => {
  it('finds the requests of the exact student ID', SLOW, async () => {
    const res = await get('?studentId=58-1002');
    assertOk(res);
    assert.deepEqual(res.body.data.map((r) => r.student.studentId), ['58-1002']);
  });

  it('matches part of an ID', SLOW, async () => {
    const res = await get('?studentId=58-');
    assert.deepEqual(res.body.data.map((r) => r.student.studentId).sort(), ['58-1001', '58-1002']);
    assert.equal(res.body.pagination.total, 2);
  });

  it('returns an empty list when no student matches, and treats regex characters as text', SLOW, async () => {
    for (const term of ['99-9999', '.*']) {
      const res = await get(`?studentId=${encodeURIComponent(term)}`);
      assertOk(res);
      assert.deepEqual(res.body.data, []);
      assert.equal(res.body.pagination.total, 0);
    }
  });

  it('ignores an empty search', SLOW, async () => {
    const res = await get('?studentId=');
    assert.equal(res.body.pagination.total, 3);
  });

  it('rejects an invalid page', SLOW, async () => {
    assertError(await get('?page=0'), 400);
  });
});
