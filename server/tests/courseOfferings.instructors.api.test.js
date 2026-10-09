// API tests for GET /api/course-offerings/instructors, run against Timeplex_test: the list the
// administrator's offering form fills its instructor picker from (reqs 22 and 25). Instructors have
// no create endpoint, so they are saved through their model.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const INSTRUCTORS = '/api/course-offerings/instructors';

let adminToken;
let coordinatorToken;
let studentToken;

const get = (token) => api().get(INSTRUCTORS).set('Authorization', `Bearer ${token}`);

describe('GET /api/course-offerings/instructors', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    adminToken = (await login(await createUser('administrator'))).accessToken;
    coordinatorToken = (await login(await createUser('coordinator'))).accessToken;
    studentToken = (await login(await createUser('student'))).accessToken;

    // Saved out of order, so the sorting is the API's doing
    await Instructor.create([
      { name: 'Mona Adel', email: 'mona.adel@guc.edu.eg' },
      { name: 'Ahmed Samir', email: 'ahmed.samir@guc.edu.eg' },
      { name: 'Yara Hany', email: 'yara.hany@guc.edu.eg' },
    ]);
  });

  after(async () => {
    await dropTestDb();
  });

  it('is for administrators only', async () => {
    assertError(await api().get(INSTRUCTORS), 401);
    assertError(await get(coordinatorToken), 403);
    assertError(await get(studentToken), 403);
  });

  it('lists every instructor sorted by name, with exactly _id, name and email', async () => {
    const res = await get(adminToken);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['instructors']);
    assert.deepEqual(res.body.instructors.map((instructor) => instructor.name), ['Ahmed Samir', 'Mona Adel', 'Yara Hany']);
    for (const instructor of res.body.instructors) {
      assert.deepEqual(Object.keys(instructor).sort(), ['_id', 'email', 'name']);
      assert.match(instructor._id, /^[0-9a-f]{24}$/);
    }
    assert.equal(res.body.instructors[1].email, 'mona.adel@guc.edu.eg');
  });

  it('answers an empty list when there are no instructors', async () => {
    await Instructor.deleteMany({});
    const res = await get(adminToken);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.instructors, []);
  });
});
