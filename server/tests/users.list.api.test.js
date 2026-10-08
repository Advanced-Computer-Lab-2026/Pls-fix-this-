// API tests for GET /api/users (req 10): an administrator finds any account, staff or student,
// to activate or deactivate it. Run against Timeplex_test.
// Expected bodies are written out, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const USERS = '/api/users';
const ROW_KEYS = ['id', 'fullName', 'gucEmail', 'role', 'isActive'];

const users = {};
const tokens = {};

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${tokens[who]}`) : request);
const list = (query = '', who = 'administrator') => as(api().get(`${USERS}${query ? `?${query}` : ''}`), who);

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

const names = (res) => res.body.users.map((user) => user.fullName);

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.administrator = await createUser('administrator', { fullName: 'Adam Admin' });
  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  // Neither in the advising system nor active: only this list can lead the administrator to it
  users.deactivatedAdvisor = await createUser('advisor', {
    fullName: 'Karim Deactivated',
    gucEmail: 'karim.deactivated@guc.edu.eg',
    isActive: false,
  });
  users.student = await createUser('student', { fullName: 'Omar Student', studentId: '58-3001' });

  for (const who of ['administrator', 'coordinator', 'advisor', 'student']) {
    tokens[who] = (await login(users[who])).accessToken;
  }
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('GET /api/users: every account, for an administrator', () => {
  it('lists staff and students alike, deactivated ones included, sorted by role then name', SLOW, async () => {
    const res = await list();
    assertOk(res);
    assert.deepEqual(names(res), [
      'Adam Admin',
      'Hoda Advisor',
      'Karim Deactivated',
      'Mona Coordinator',
      'Omar Student',
    ]);
    assert.deepEqual({ page: res.body.page, limit: res.body.limit, total: res.body.total }, { page: 1, limit: 20, total: 5 });
  });

  it('gives each account exactly its id, name, email, role and status, and nothing private', SLOW, async () => {
    const res = await list('search=karim');
    assertOk(res);
    assert.deepEqual(res.body.users, [
      {
        id: users.deactivatedAdvisor.id,
        fullName: 'Karim Deactivated',
        gucEmail: 'karim.deactivated@guc.edu.eg',
        role: 'advisor',
        isActive: false,
      },
    ]);
    const all = await list();
    for (const row of all.body.users) assert.deepEqual(Object.keys(row).sort(), [...ROW_KEYS].sort());
    for (const key of ['password', 'resetOtpHash', 'studentId', 'advisorId', '_id', '__v']) {
      assert.ok(!allKeys(all.body).includes(key), `${key} leaked`);
    }
  });

  it('finds a deactivated advisor whose id then reactivates them', SLOW, async () => {
    const found = await list('role=advisor&accountStatus=inactive');
    assertOk(found);
    assert.deepEqual(names(found), ['Karim Deactivated']);

    const reactivated = await as(api().patch(`${USERS}/${found.body.users[0].id}/status`), 'administrator').send({
      isActive: true,
    });
    assertOk(reactivated);
    // The PATCH answer has the same shape as a list row, so a client can swap the row in place
    assert.deepEqual(Object.keys(reactivated.body.user).sort(), [...ROW_KEYS].sort());

    assert.deepEqual(names(await list('role=advisor&accountStatus=inactive')), []);
    assert.deepEqual(names(await list('role=advisor&accountStatus=active')), ['Hoda Advisor', 'Karim Deactivated']);
    // Put back, so the other tests see the same data whatever their order
    await as(api().patch(`${USERS}/${users.deactivatedAdvisor.id}/status`), 'administrator').send({ isActive: false });
  });

  it('filters by role, including coordinators and administrators', SLOW, async () => {
    assert.deepEqual(names(await list('role=coordinator')), ['Mona Coordinator']);
    assert.deepEqual(names(await list('role=administrator')), ['Adam Admin']);
    assert.deepEqual(names(await list('role=student')), ['Omar Student']);
  });

  it('searches part of a name, an email or a student ID, ignoring case', SLOW, async () => {
    assert.deepEqual(names(await list('search=MONA')), ['Mona Coordinator']);
    assert.deepEqual(names(await list(`search=${encodeURIComponent('karim.deactivated@')}`)), ['Karim Deactivated']);
    assert.deepEqual(names(await list('search=58-30')), ['Omar Student']);
    assert.deepEqual(names(await list('search=nobody')), []);
  });

  it('treats regex characters as plain text, and a blank search as no search', SLOW, async () => {
    const res = await list(`search=${encodeURIComponent('58-3(')}`);
    assertOk(res);
    assert.deepEqual(names(res), []);
    assert.equal((await list('search=%20%20')).body.total, 5);
  });

  it('pages the results', SLOW, async () => {
    const first = await list('limit=2');
    const second = await list('limit=2&page=2');
    const last = await list('limit=2&page=3');
    assert.deepEqual(names(first), ['Adam Admin', 'Hoda Advisor']);
    assert.deepEqual(names(second), ['Karim Deactivated', 'Mona Coordinator']);
    assert.deepEqual(names(last), ['Omar Student']);
    assert.deepEqual([second.body.page, second.body.limit, second.body.total], [2, 2, 5]);
  });

  it('rejects values that are not allowed, naming the parameter', SLOW, async () => {
    assertError(await list('role=teacher'), 400, /role/);
    assertError(await list('accountStatus=banned'), 400, /accountStatus/);
    assertError(await list('limit=101'), 400, /limit/);
    assertError(await list('page=0'), 400, /page/);
    assertError(await list(`search=${'a'.repeat(101)}`), 400, /search/);
  });

  it('is for administrators only', SLOW, async () => {
    for (const who of ['coordinator', 'advisor', 'student']) assertError(await list('', who), 403);
    assertError(await as(api().get(USERS)), 401);
  });
});
