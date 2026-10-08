// API tests for GET /api/advisors (reqs 11-12): the advisors currently in the advising system,
// run against Timeplex_test. Expected bodies are written out, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login, storedUser } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const ADVISORS = '/api/advisors';
const users = {};
const tokens = {};

const get = (who) => {
  const request = api().get(ADVISORS);
  return who ? request.set('Authorization', `Bearer ${tokens[who]}`) : request;
};

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

const names = (res) => res.body.data.map((advisor) => advisor.fullName);

before(async () => {
  mockResend(); // removing an advisor sends an email; the fake fetch records it instead
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.administrator = await createUser('administrator');
  users.zeinab = await createUser('advisor', { fullName: 'Zeinab Added', gucEmail: 'zeinab.added@guc.edu.eg', inAdvisingSystem: true });
  users.ahmed = await createUser('advisor', { fullName: 'Ahmed Added', gucEmail: 'ahmed.added@guc.edu.eg', inAdvisingSystem: true });
  users.deactivated = await createUser('advisor', {
    fullName: 'Mariam Deactivated',
    gucEmail: 'mariam.deactivated@guc.edu.eg',
    inAdvisingSystem: true,
    isActive: false,
  });
  users.notAdded = await createUser('advisor', { fullName: 'Nabil Not Added', inAdvisingSystem: false });

  // Ahmed advises two students, Zeinab one
  for (const [studentId, advisor] of [['58-2001', 'ahmed'], ['58-2002', 'ahmed'], ['58-2003', 'zeinab']]) {
    const student = await createUser('student', { studentId, studentType: 'advising', advisorId: users[advisor]._id });
    if (advisor === 'zeinab') users.zeinabStudent = student;
  }

  for (const who of ['coordinator', 'administrator', 'ahmed']) tokens[who] = (await login(users[who])).accessToken;
  users.student = await createUser('student');
  tokens.student = (await login(users.student)).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('GET /api/advisors: the advisors currently in the advising system', () => {
  it('lists every added advisor by name, deactivated ones included, and nobody else', SLOW, async () => {
    const res = await get('coordinator');
    assertOk(res);
    assert.equal(res.body.success, true);
    assert.deepEqual(names(res), ['Ahmed Added', 'Mariam Deactivated', 'Zeinab Added']);
  });

  it('gives each advisor their account status and how many students they advise', SLOW, async () => {
    const res = await get('coordinator');
    assertOk(res);
    assert.deepEqual(res.body.data, [
      {
        id: users.ahmed.id,
        fullName: 'Ahmed Added',
        gucEmail: 'ahmed.added@guc.edu.eg',
        accountStatus: 'active',
        inAdvisingSystem: true,
        assignedStudentCount: 2,
      },
      {
        id: users.deactivated.id,
        fullName: 'Mariam Deactivated',
        gucEmail: 'mariam.deactivated@guc.edu.eg',
        accountStatus: 'inactive',
        inAdvisingSystem: true,
        assignedStudentCount: 0,
      },
      {
        id: users.zeinab.id,
        fullName: 'Zeinab Added',
        gucEmail: 'zeinab.added@guc.edu.eg',
        accountStatus: 'active',
        inAdvisingSystem: true,
        assignedStudentCount: 1,
      },
    ]);
  });

  it('follows adding and removing: a removed advisor leaves the list, an added one joins it', SLOW, async () => {
    const asCoordinator = (request) => request.set('Authorization', `Bearer ${tokens.coordinator}`);

    // Zeinab's student was given her directly, with no advisor history: removal must still work
    const removed = await asCoordinator(api().delete(`${ADVISORS}?email=zeinab.added@guc.edu.eg`));
    assert.equal(removed.status, 200, `removing failed: ${removed.text}`);
    assert.equal((await storedUser(users.zeinabStudent)).advisorId, undefined, 'the student kept the removed advisor');
    const added = await asCoordinator(api().post(ADVISORS)).send({ gucEmail: users.notAdded.gucEmail });
    assert.equal(added.status, 201, `adding failed: ${added.text}`);

    const res = await get('coordinator');
    assertOk(res);
    assert.deepEqual(names(res), ['Ahmed Added', 'Mariam Deactivated', 'Nabil Not Added']);
    assert.equal(res.body.data.find((advisor) => advisor.fullName === 'Nabil Not Added').assignedStudentCount, 0);
  });

  it('is for Coordinators only', SLOW, async () => {
    for (const who of ['administrator', 'ahmed', 'student']) assertError(await get(who), 403);
    assertError(await get(), 401);
  });
});
