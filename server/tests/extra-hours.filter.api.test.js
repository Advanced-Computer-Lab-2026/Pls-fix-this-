// API tests for req 86: filter extra-hours requests by requesting Advisor, Coordinator decision,
// settlement option and settlement status (GET /api/extra-hours-requests?...). Run against Timeplex_test.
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

const get = (query = '', who = 'coordinator') => {
  const req = api().get(`${URL}${query ? `?${query}` : ''}`);
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};
// Each test request is for its own student, so the student IDs name the rows
const ids = (res) => res.body.data.map((row) => row.student.studentId).sort();

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.hoda = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.karim = await createUser('advisor', { fullName: 'Karim Advisor', inAdvisingSystem: true });

  const make = async (studentId, advisor, fields = {}) => {
    const student = await createUser('student', { studentType: 'advising', advisorId: advisor._id, studentId });
    await ExtraHoursRequest.create({
      student: student._id,
      requestedBy: advisor._id,
      term: new mongoose.Types.ObjectId(),
      courses: [{ course: new mongoose.Types.ObjectId(), courseCode: 'MATH 203', creditHours: 2, isRepeated: false }],
      eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false },
      ...fields,
    });
  };
  // 58-1001 pending | 58-1002 approved, no option chosen | 58-1003 paid now | 58-1004 deferred | 58-1005 rejected
  await make('58-1001', users.hoda);
  await make('58-1002', users.hoda, { decision: 'Approved', settlementStatus: 'awaiting_payment_choice' });
  await make('58-1003', users.karim, { decision: 'Approved', settlementOption: 'pay_now', settlementStatus: 'paid' });
  await make('58-1004', users.karim, { decision: 'Approved', settlementOption: 'next_installment', settlementStatus: 'deferred' });
  await make('61-1005', users.karim, { decision: 'Rejected' });

  for (const who of ['coordinator', 'hoda']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 86: filter extra-hours requests', () => {
  it('by requesting Advisor', SLOW, async () => {
    const res = await get(`advisor=${users.hoda._id}`);
    assertOk(res);
    assert.deepEqual(ids(res), ['58-1001', '58-1002']);
    assert.ok(res.body.data.every((row) => row.requestedBy.fullName === 'Hoda Advisor'));
  });

  it('by Coordinator decision', SLOW, async () => {
    assert.deepEqual(ids(await get('decision=Pending')), ['58-1001']);
    assert.deepEqual(ids(await get('decision=Approved')), ['58-1002', '58-1003', '58-1004']);
    assert.deepEqual(ids(await get('decision=Rejected')), ['61-1005']);
  });

  it('by settlement option, with "none" for not chosen yet', SLOW, async () => {
    assert.deepEqual(ids(await get('settlementOption=pay_now')), ['58-1003']);
    assert.deepEqual(ids(await get('settlementOption=next_installment')), ['58-1004']);
    assert.deepEqual(ids(await get('settlementOption=none')), ['58-1001', '58-1002', '61-1005']);
  });

  it('by settlement status, with "none" for not recorded yet', SLOW, async () => {
    assert.deepEqual(ids(await get('settlementStatus=awaiting_payment_choice')), ['58-1002']);
    assert.deepEqual(ids(await get('settlementStatus=paid')), ['58-1003']);
    assert.deepEqual(ids(await get('settlementStatus=none')), ['58-1001', '61-1005']);
  });

  it('combines filters with each other and with the student ID search (req 85)', SLOW, async () => {
    assert.deepEqual(ids(await get(`advisor=${users.karim._id}&decision=Approved`)), ['58-1003', '58-1004']);
    assert.deepEqual(ids(await get(`advisor=${users.karim._id}&decision=Approved&settlementStatus=deferred`)), ['58-1004']);
    assert.deepEqual(ids(await get(`advisor=${users.karim._id}&studentId=61-`)), ['61-1005']);
    const res = await get(`advisor=${users.hoda._id}&settlementOption=pay_now`);
    assertOk(res);
    assert.deepEqual(res.body.data, []);
    assert.equal(res.body.pagination.total, 0);
  });

  it('counts the filtered rows in the pagination', SLOW, async () => {
    const res = await get('decision=Approved&limit=2');
    assert.equal(res.body.data.length, 2);
    assert.deepEqual(res.body.pagination, { page: 1, limit: 2, total: 3, totalPages: 2 });
  });

  it('rejects unknown filter values', SLOW, async () => {
    assertError(await get('advisor=abc'), 400);
    assertError(await get('decision=Maybe'), 400);
    assertError(await get('settlementOption=cash'), 400);
    assertError(await get('settlementStatus=Paid'), 400); // stored values are lower case: paid
  });
});

describe('req 86: filter options for the dropdowns', () => {
  it('lists the advisors and every allowed value', SLOW, async () => {
    const res = await api().get(`${URL}/filter-options`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assertOk(res);
    const data = res.body.data;
    assert.deepEqual(data.advisors.map((a) => a.fullName).sort(), ['Hoda Advisor', 'Karim Advisor']);
    assert.deepEqual(data.decisions, ['Pending', 'Approved', 'Rejected', 'Withdrawn', 'Cancelled']);
    assert.deepEqual(data.settlementOptions, ['pay_now', 'next_installment', 'none']);
    assert.ok(data.settlementStatuses.includes('awaiting_payment_choice') && data.settlementStatuses.includes('none'));
  });

  it('is only for Coordinators', SLOW, async () => {
    const res = await api().get(`${URL}/filter-options`).set('Authorization', `Bearer ${tokens.hoda}`);
    assertError(res, 403);
  });
});