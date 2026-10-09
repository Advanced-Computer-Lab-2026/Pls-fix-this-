// API tests for GET /api/users/me/profile (view my profile), run against Timeplex_test, followed by a
// smoke check that PATCH /api/users/:id/status is guarded now that the users router is mounted.
// Expected bodies are written out from the contract, never built with the app's own buildProfile.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import {
  TEST_DB_NAME,
  assertTestDb,
  buildIndexes,
  clearTestDb,
  commandsByDatabase,
  connectTestDb,
  dropTestDb,
} from './helpers/testDb.js';
import {
  PASSWORD,
  allKeys,
  api,
  assertError,
  createUser,
  login,
  logoutWith,
  signAccess,
  startSession,
  storedUser,
  updateUser,
} from './helpers/authFixtures.js';
import { mockResend, outbox } from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const PROFILE = '/api/users/me/profile';

const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];
const STAFF_ROLES = ['advisor', 'coordinator', 'administrator'];

const STAFF_KEYS = ['fullName', 'gucEmail', 'role'];
const STUDENT_KEYS = [
  ...STAFF_KEYS,
  'studentId',
  'studentType',
  'major',
  'currentSemester',
  'academicStanding',
  'assignedAdvisor',
  'scheduleStatus',
];
const ADVISOR_KEYS = ['fullName', 'gucEmail'];

// Stored on a user, or shown by other endpoints, but never part of a profile
const HIDDEN_KEYS = [
  'password',
  '_id',
  'id',
  'isActive',
  'accountStatus',
  'advisorHistory',
  'inAdvisingSystem',
  'createdAt',
  'updatedAt',
  'lastUpdate',
  '__v',
];

// The three messages the contract allows when there is no valid access token
const UNAUTHENTICATED = /^(Not authenticated|Invalid token|Token expired)$/;

// The student list module derives the status from collections other teams have not built yet and
// finds them by model name. These stand-ins exist only in this test file's process. They are
// registered at import time, so buildIndexes() creates their collections in Timeplex_test.
function standIn(name, fields) {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema(
    { student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, ...fields },
    { timestamps: true }
  );
  return mongoose.model(name, schema);
}

const sources = {
  Schedule: standIn('Schedule', { status: String }),
  SwapRequest: standIn('SwapRequest', { status: String }),
  SlotChangeRequest: standIn('SlotChangeRequest', { status: String }),
  ExtraHoursRequest: standIn('ExtraHoursRequest', {
    decision: String,
    settlementOption: String,
    settlementStatus: String,
  }),
};

// Rows are stamped a second apart in the order they are added, unless a test passes its own time
let tick = Date.now() - 24 * 60 * 60 * 1000;
const nextTime = () => new Date((tick += 1000));

// Inserted through the driver with explicit timestamps, so a test decides which row is the newest
async function addRow(source, owner, fields, at = nextTime()) {
  assertTestDb();
  const { insertedId } = await sources[source].collection.insertOne({
    student: owner._id,
    ...fields,
    createdAt: at,
    updatedAt: at,
  });
  return insertedId;
}

async function changeRow(source, _id, fields) {
  assertTestDb();
  const { modifiedCount } = await sources[source].collection.updateOne(
    { _id },
    { $set: { ...fields, updatedAt: nextTime() } }
  );
  assert.equal(modifiedCount, 1, 'there was no row to change');
}

async function removeRows(source, owner) {
  assertTestDb();
  await sources[source].collection.deleteMany({ student: owner._id });
}

const getProfile = (accessToken) => api().get(PROFILE).set('Authorization', `Bearer ${accessToken}`);

// Logs the user in and asks for their profile
async function profileOf(user) {
  const { accessToken } = await login(user);
  return getProfile(accessToken);
}

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
}

// The whole body the contract promises a staff member
const staffBody = (user) => ({
  profile: { fullName: user.fullName, gucEmail: user.gucEmail, role: user.role },
});

// The whole body the contract promises a student; the advisor is an account or null
const studentBody = (student, { assignedAdvisor = null, scheduleStatus }) => ({
  profile: {
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    role: 'student',
    studentId: student.studentId,
    studentType: student.studentType,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    assignedAdvisor: assignedAdvisor && { fullName: assignedAdvisor.fullName, gucEmail: assignedAdvisor.gucEmail },
    scheduleStatus,
  },
});

// A response that is not a profile must not carry anything of the account either
function assertNoProfile(res, ...accounts) {
  assert.equal(res.body?.profile, undefined, 'the response carries a profile');
  for (const account of accounts) {
    assert.equal(res.text.includes(account.gucEmail), false, `${account.gucEmail} is in the response`);
    assert.equal(res.text.includes(account.fullName), false, `the name of ${account.gucEmail} is in the response`);
  }
}

// One active account per staff role, shared by the tests that do not change them
const staff = {};

// What a coordinator is shown for the same student: the other consumer of the same derivation
async function workflowStatusSeenByCoordinator(student) {
  const { accessToken } = await login(staff.coordinator);
  const res = await api().get(`/api/students/${student.id}`).set('Authorization', `Bearer ${accessToken}`);
  assert.equal(res.status, 200, `GET /api/students/:id failed with ${res.status}: ${res.text}`);
  assert.equal(typeof res.body.data?.workflowStatus, 'string', 'the student details carry no workflowStatus');
  return res.body.data.workflowStatus;
}

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  for (const role of STAFF_ROLES) staff[role] = await createUser(role);
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('GET /api/users/me/profile: the body for each role', () => {
  for (const role of STAFF_ROLES) {
    it(`gives a ${role} exactly their full name, GUC email and role`, SLOW, async () => {
      const gucEmail = `mona.adel.${role}@guc.edu.eg`;
      const user = await createUser(role, { fullName: 'Mona Adel', gucEmail });

      const res = await profileOf(user);

      assertOk(res);
      assert.deepEqual(res.body, { profile: { fullName: 'Mona Adel', gucEmail, role } });
    });
  }

  it('gives staff exactly those three keys even when student fields are stored on their record', SLOW, async () => {
    for (const role of STAFF_ROLES) {
      const user = await createUser(role);
      // An update query on purpose: it skips the model's check that keeps these fields off staff
      await updateUser(user, {
        studentId: `99-${role}`,
        studentType: 'advising',
        major: 'CSEN',
        currentSemester: 4,
        academicStanding: 'probation',
        advisorId: staff.advisor._id,
      });
      assert.equal((await storedUser(user)).studentType, 'advising', 'the student fields were not stored');
      await addRow('Schedule', user, { status: 'Draft' });

      const res = await profileOf(user);

      assertOk(res);
      assert.deepEqual(res.body, staffBody(user));
    }
  });

  it('gives a normal student the student fields, a null advisor and "Schedule Not Assigned"', SLOW, async () => {
    const student = await createUser('student', {
      fullName: 'Omar Khaled',
      gucEmail: 'omar.khaled@student.guc.edu.eg',
      studentId: '52-0001',
      major: 'MET',
      currentSemester: 7,
      academicStanding: 'probation',
    });

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(res.body, {
      profile: {
        fullName: 'Omar Khaled',
        gucEmail: 'omar.khaled@student.guc.edu.eg',
        role: 'student',
        studentId: '52-0001',
        studentType: 'normal',
        major: 'MET',
        currentSemester: 7,
        academicStanding: 'probation',
        assignedAdvisor: null,
        scheduleStatus: 'Schedule Not Assigned',
      },
    });
  });

  it('gives an advising student their advisor as exactly { fullName, gucEmail } and "Not Started"', SLOW, async () => {
    const advisor = await createUser('advisor', {
      fullName: 'Hoda Samir',
      gucEmail: 'hoda.samir@guc.edu.eg',
      inAdvisingSystem: true,
    });
    const student = await createUser('student', {
      fullName: 'Salma Tarek',
      gucEmail: 'salma.tarek@student.guc.edu.eg',
      studentId: '52-0002',
      studentType: 'advising',
      major: 'CSEN',
      currentSemester: 3,
      academicStanding: 'good_standing',
      advisorId: advisor._id,
    });

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(res.body, {
      profile: {
        fullName: 'Salma Tarek',
        gucEmail: 'salma.tarek@student.guc.edu.eg',
        role: 'student',
        studentId: '52-0002',
        studentType: 'advising',
        major: 'CSEN',
        currentSemester: 3,
        academicStanding: 'good_standing',
        assignedAdvisor: { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' },
        scheduleStatus: 'Not Started',
      },
    });
  });

  it('gives an advising student with no advisor a null assignedAdvisor, with the key still there', SLOW, async () => {
    const student = await createUser('student', { studentType: 'advising' });
    assert.equal((await storedUser(student)).advisorId, undefined, 'the fixture has an advisor after all');

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(res.body, studentBody(student, { assignedAdvisor: null, scheduleStatus: 'Not Started' }));
    assert.ok('assignedAdvisor' in res.body.profile, 'the assignedAdvisor key is missing');
    assert.match(res.text, /"assignedAdvisor":null/);
  });

  it('gives a normal student a null assignedAdvisor even when one is stored on their record', SLOW, async () => {
    const student = await createUser('student', { studentType: 'normal', advisorId: staff.advisor._id });
    assert.equal(String((await storedUser(student)).advisorId), staff.advisor.id, 'no advisor was stored');

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(
      res.body,
      studentBody(student, { assignedAdvisor: null, scheduleStatus: 'Schedule Not Assigned' })
    );
    assertNoProfile({ body: {}, text: res.text }, staff.advisor);
  });
});

describe('GET /api/users/me/profile: scheduleStatus', () => {
  // Expected values are the literals of constants/workflowStatus.js, not a call to the rules
  const cases = [
    { name: 'a normal student with no schedule (fallback)', studentType: 'normal', rows: [], expected: 'Schedule Not Assigned' },
    { name: 'an advising student with no schedule (fallback)', studentType: 'advising', rows: [], expected: 'Not Started' },
    {
      name: 'a normal student who has a schedule',
      studentType: 'normal',
      rows: [['Schedule', { status: 'Assigned' }]],
      expected: 'Schedule Assigned',
    },
    {
      name: 'an advising student whose schedule is a draft',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Draft' }]],
      expected: 'Draft',
    },
    {
      name: 'an advising student whose schedule is ready for review',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Ready for Student Review' }]],
      expected: 'Ready for Student Review',
    },
    {
      name: 'an advising student whose schedule was processed',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Processed' }]],
      expected: 'Processed',
    },
    {
      name: 'an advising student whose schedule was reopened',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Reopened' }]],
      expected: 'Reopened',
    },
    // The status does not come from the schedule alone: these fail if only the Schedule row is loaded
    {
      name: 'a normal student with a schedule and an open swap request',
      studentType: 'normal',
      rows: [['Schedule', { status: 'Assigned' }], ['SwapRequest', { status: 'Open' }]],
      expected: 'Swap Request Open',
    },
    {
      name: 'an advising student with a draft and a pending extra-hours request',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Draft' }], ['ExtraHoursRequest', { decision: 'Pending' }]],
      expected: 'Pending Approval',
    },
    {
      name: 'an advising student with a reviewed schedule and a pending slot-change request',
      studentType: 'advising',
      rows: [['Schedule', { status: 'Ready for Student Review' }], ['SlotChangeRequest', { status: 'Pending' }]],
      expected: 'Change Request Pending',
    },
  ];

  for (const { name, studentType, rows, expected } of cases) {
    it(`is "${expected}" for ${name}, as the coordinator sees it`, SLOW, async () => {
      const advising = studentType === 'advising';
      const student = await createUser('student', {
        studentType,
        ...(advising && { advisorId: staff.advisor._id }),
      });
      for (const [source, fields] of rows) await addRow(source, student, fields);

      const res = await profileOf(student);

      assertOk(res);
      assert.deepEqual(
        res.body,
        studentBody(student, { assignedAdvisor: advising ? staff.advisor : null, scheduleStatus: expected })
      );
      assert.equal(res.body.profile.scheduleStatus, await workflowStatusSeenByCoordinator(student));
    });
  }

  it('uses the most recently updated schedule when a student has several, whatever the insertion order', SLOW, async () => {
    const hour = 60 * 60 * 1000;
    const older = new Date(Date.now() - 3 * hour);
    const newer = new Date(Date.now() - 1 * hour);
    // Team 4 allows one schedule per student per term, so a student's two schedules are in two terms
    const olderTerm = new mongoose.Types.ObjectId();
    const newerTerm = new mongoose.Types.ObjectId();

    const newestInsertedLast = await createUser('student', { studentType: 'advising' });
    await addRow('Schedule', newestInsertedLast, { status: 'Processed', termId: olderTerm }, older);
    await addRow('Schedule', newestInsertedLast, { status: 'Draft', termId: newerTerm }, newer);

    const newestInsertedFirst = await createUser('student', { studentType: 'advising' });
    await addRow('Schedule', newestInsertedFirst, { status: 'Draft', termId: newerTerm }, newer);
    await addRow('Schedule', newestInsertedFirst, { status: 'Processed', termId: olderTerm }, older);

    for (const student of [newestInsertedLast, newestInsertedFirst]) {
      const res = await profileOf(student);
      assertOk(res);
      assert.equal(res.body.profile.scheduleStatus, 'Draft');
      assert.equal(res.body.profile.scheduleStatus, await workflowStatusSeenByCoordinator(student));
    }
  });

  it("is not affected by another student's schedule", SLOW, async () => {
    const withSchedule = await createUser('student', { studentType: 'advising' });
    const withoutSchedule = await createUser('student', { studentType: 'advising' });
    const normal = await createUser('student');
    await addRow('Schedule', withSchedule, { status: 'Processed' });

    const [mine, theirs, plain] = [
      await profileOf(withSchedule),
      await profileOf(withoutSchedule),
      await profileOf(normal),
    ];

    assert.equal(mine.body.profile.scheduleStatus, 'Processed');
    assert.equal(theirs.body.profile.scheduleStatus, 'Not Started');
    assert.equal(plain.body.profile.scheduleStatus, 'Schedule Not Assigned');
  });

  it('is derived on every request: it follows the schedule as it changes and is never stored', SLOW, async () => {
    const student = await createUser('student', { studentType: 'advising' });
    const { accessToken } = await login(student);
    const status = async () => {
      const res = await getProfile(accessToken);
      assertOk(res);
      return res.body.profile.scheduleStatus;
    };

    assert.equal(await status(), 'Not Started');
    const row = await addRow('Schedule', student, { status: 'Draft' });
    assert.equal(await status(), 'Draft');
    await changeRow('Schedule', row, { status: 'Ready for Student Review' });
    assert.equal(await status(), 'Ready for Student Review');
    await changeRow('Schedule', row, { status: 'Processed' });
    assert.equal(await status(), 'Processed');
    assert.equal(await status(), await workflowStatusSeenByCoordinator(student));
    await removeRows('Schedule', student);
    assert.equal(await status(), 'Not Started');

    const stored = await storedUser(student);
    for (const key of ['scheduleStatus', 'workflowStatus', 'status']) {
      assert.equal(key in stored, false, `${key} was stored on the user`);
    }
  });

  it('follows the student type: the same schedule reads differently once the student is normal', SLOW, async () => {
    const student = await createUser('student', { studentType: 'advising', advisorId: staff.advisor._id });
    await addRow('Schedule', student, { status: 'Draft' });
    const { accessToken } = await login(student);

    const asAdvising = await getProfile(accessToken);
    assert.equal(asAdvising.body.profile.scheduleStatus, 'Draft');
    assert.deepEqual(asAdvising.body.profile.assignedAdvisor, {
      fullName: staff.advisor.fullName,
      gucEmail: staff.advisor.gucEmail,
    });

    await updateUser(student, { studentType: 'normal' });
    const asNormal = await getProfile(accessToken);

    assertOk(asNormal);
    assert.equal(asNormal.body.profile.studentType, 'normal');
    assert.equal(asNormal.body.profile.scheduleStatus, 'Schedule Assigned');
    assert.equal(asNormal.body.profile.assignedAdvisor, null);
    assert.equal(asNormal.body.profile.scheduleStatus, await workflowStatusSeenByCoordinator(student));
  });

  it('gives staff no scheduleStatus even when a schedule row names their account', SLOW, async () => {
    for (const role of STAFF_ROLES) {
      const user = await createUser(role);
      await addRow('Schedule', user, { status: 'Processed' });

      const res = await profileOf(user);

      assertOk(res);
      assert.deepEqual(res.body, staffBody(user));
    }
  });

  // DOCUMENTATION.md 2.3, known limitations: "Until the schedule, swap and extra-hours collections
  // exist, every student shows the starting status for their type." That is the app as it is deployed
  // today: it registers none of the four models, while every other test here runs with the stand-ins.
  it('is the starting status for every student while the app has no schedule or request models, as deployed today', SLOW, async () => {
    const normal = await createUser('student');
    const advising = await createUser('student', { studentType: 'advising', advisorId: staff.advisor._id });
    // Rows that change both statuses whenever their collection is read (the control just below)
    await addRow('Schedule', normal, { status: 'Processed' });
    await addRow('Schedule', advising, { status: 'Draft' });
    const asNormal = (await login(normal)).accessToken;
    const asAdvising = (await login(advising)).accessToken;
    assert.equal((await getProfile(asNormal)).body.profile.scheduleStatus, 'Schedule Assigned');
    assert.equal((await getProfile(asAdvising)).body.profile.scheduleStatus, 'Draft');

    const schemas = Object.entries(sources).map(([name, model]) => [name, model.schema]);
    for (const [name] of schemas) mongoose.deleteModel(name);
    let responses;
    try {
      for (const [name] of schemas) assert.equal(name in mongoose.models, false, `${name} is still registered`);
      responses = [await getProfile(asNormal), await getProfile(asAdvising)];
    } finally {
      // Put back for the tests that follow; addRow writes through whatever sources holds
      for (const [name, schema] of schemas) sources[name] = mongoose.model(name, schema);
    }

    for (const res of responses) assertOk(res);
    assert.deepEqual(responses[0].body, studentBody(normal, { scheduleStatus: 'Schedule Not Assigned' }));
    assert.deepEqual(
      responses[1].body,
      studentBody(advising, { assignedAdvisor: staff.advisor, scheduleStatus: 'Not Started' })
    );
    // The stand-ins are read again, so the two answers above came from the models being absent
    assert.equal((await getProfile(asNormal)).body.profile.scheduleStatus, 'Schedule Assigned');
    assert.equal((await getProfile(asAdvising)).body.profile.scheduleStatus, 'Draft');
  });
});

describe('GET /api/users/me/profile: only your own profile', () => {
  let alice;
  let bob;
  let aliceAdvisor;
  let bobAdvisor;
  let administrator;

  const aliceBody = () => studentBody(alice, { assignedAdvisor: aliceAdvisor, scheduleStatus: 'Not Started' });
  const bobBody = () => studentBody(bob, { assignedAdvisor: bobAdvisor, scheduleStatus: 'Processed' });

  before(async () => {
    aliceAdvisor = await createUser('advisor', { fullName: 'Advisor Of Alice' });
    bobAdvisor = await createUser('advisor', { fullName: 'Advisor Of Bob' });
    alice = await createUser('student', {
      fullName: 'Alice Only',
      studentType: 'advising',
      major: 'CSEN',
      currentSemester: 2,
      advisorId: aliceAdvisor._id,
    });
    bob = await createUser('student', {
      fullName: 'Bob Other',
      studentType: 'advising',
      major: 'DMET',
      currentSemester: 9,
      academicStanding: 'probation',
      advisorId: bobAdvisor._id,
    });
    // The two differ in the derived status as well as in every stored field
    await addRow('Schedule', bob, { status: 'Processed' });
    administrator = await createUser('administrator', { fullName: 'Admin Reader' });
  }, VERY_SLOW);

  it('gives two users each their own data', SLOW, async () => {
    const [a, b] = [await profileOf(alice), await profileOf(bob)];

    assertOk(a);
    assertOk(b);
    assert.deepEqual(a.body, aliceBody());
    assert.deepEqual(b.body, bobBody());
    assertNoProfile({ body: {}, text: a.text }, bob, bobAdvisor);
    assertNoProfile({ body: {}, text: b.text }, alice, aliceAdvisor);
  });

  it('keeps simultaneous requests apart', VERY_SLOW, async () => {
    const students = [];
    for (let i = 0; i < 4; i += 1) students.push(await createUser('student', { major: `MAJOR-${i}` }));
    const callers = [alice, bob, administrator, ...students, staff.coordinator];
    const tokens = [];
    for (const user of callers) tokens.push((await login(user)).accessToken);

    for (let round = 1; round <= 3; round += 1) {
      const responses = await Promise.all(tokens.map((token) => getProfile(token)));
      responses.forEach((res, i) => {
        assertOk(res);
        assert.equal(res.body.profile.gucEmail, callers[i].gucEmail, `round ${round}: caller ${i} got another profile`);
        assert.equal(res.body.profile.fullName, callers[i].fullName);
        assert.equal(res.body.profile.major, callers[i].major);
      });
      assert.deepEqual(responses[0].body, aliceBody());
      assert.deepEqual(responses[1].body, bobBody());
      assert.deepEqual(responses[2].body, staffBody(administrator));
    }
  });

  it('ignores a query string that names another user', SLOW, async () => {
    const { accessToken } = await login(alice);
    const email = encodeURIComponent(bob.gucEmail);
    const queries = [
      `id=${bob.id}`,
      `userId=${bob.id}`,
      `_id=${bob.id}`,
      `user=${bob.id}`,
      `sub=${bob.id}`,
      `email=${email}`,
      `gucEmail=${email}`,
      `studentId=${encodeURIComponent(bob.studentId)}`,
      `id=${bob.id}&userId=${bob.id}&email=${email}`,
      `id=${bob.id}&id=${alice.id}`,
      'id[$ne]=x',
      'role=administrator&studentType=normal',
    ];

    for (const query of queries) {
      const res = await getProfile(accessToken).query(query);
      assertOk(res);
      assert.deepEqual(res.body, aliceBody(), `?${query} changed the profile`);
    }
  });

  it('ignores a request body that names another user', SLOW, async () => {
    const { accessToken } = await login(alice);
    const bodies = [
      { id: bob.id },
      { userId: bob.id },
      { email: bob.gucEmail },
      { id: bob.id, userId: bob.id, _id: bob.id, email: bob.gucEmail, gucEmail: bob.gucEmail, user: { id: bob.id } },
      { role: 'administrator', studentType: 'normal', fullName: 'Someone Else', scheduleStatus: 'Processed' },
    ];

    for (const body of bodies) {
      const res = await getProfile(accessToken).send(body);
      assertOk(res);
      assert.deepEqual(res.body, aliceBody(), `the body ${JSON.stringify(body)} changed the profile`);
    }
  });

  it("ignores headers, cookies and stray tokens that name another user", SLOW, async () => {
    const mine = await login(alice);
    const theirs = await login(bob);

    const withHeaders = await getProfile(mine.accessToken)
      .set('X-User-Id', bob.id)
      .set('X-User', bob.gucEmail)
      .set('X-User-Email', bob.gucEmail)
      .set('X-Forwarded-User', bob.gucEmail)
      .set('X-Auth-User', bob.id)
      .set('X-Role', 'administrator')
      .set('From', bob.gucEmail);
    const withCookies = await getProfile(mine.accessToken).set(
      'Cookie',
      `refreshToken=${theirs.refreshToken}; accessToken=${theirs.accessToken}; token=${theirs.accessToken}`
    );
    const withQueryToken = await getProfile(mine.accessToken).query({
      access_token: theirs.accessToken,
      token: theirs.accessToken,
    });

    for (const res of [withHeaders, withCookies, withQueryToken]) {
      assertOk(res);
      assert.deepEqual(res.body, aliceBody());
    }
  });

  it('gives an administrator their own three fields, however the request names a student', SLOW, async () => {
    const { accessToken } = await login(administrator);

    const responses = [
      await getProfile(accessToken),
      await getProfile(accessToken).query({ id: bob.id, userId: bob.id, email: bob.gucEmail }),
      await getProfile(accessToken).send({ id: bob.id, userId: bob.id, email: bob.gucEmail }),
      await getProfile(accessToken).set('X-User-Id', bob.id),
    ];

    for (const res of responses) {
      assertOk(res);
      assert.deepEqual(res.body, staffBody(administrator));
    }
  });

  it('has no route that takes a user id: every such path answers 404 { message: "Not Found" }', VERY_SLOW, async () => {
    const tokens = {
      nobody: null,
      'a student': (await login(alice)).accessToken,
      'an administrator': (await login(administrator)).accessToken,
    };
    const paths = [
      `/api/users/${bob.id}/profile`,
      `/api/users/${bob.id}`,
      `/api/users/${alice.id}/profile`,
      `/api/users/${alice.id}`,
      `/api/users/${administrator.id}/profile`,
      `/api/users/${encodeURIComponent(bob.gucEmail)}/profile`,
      `/api/users/${encodeURIComponent(bob.studentId)}/profile`,
      `/api/users/me/profile/${bob.id}`,
      `/api/users/${bob.id}/me/profile`,
      `/api/users/me/${bob.id}`,
      '/api/users/me',
      '/api/users/profile',
      // Not '/api/users': that is the administrator's account list (req 10, tests/users.list.api.test.js)
    ];

    for (const [caller, token] of Object.entries(tokens)) {
      for (const path of paths) {
        const req = api().get(path);
        const res = await (token ? req.set('Authorization', `Bearer ${token}`) : req);
        assert.equal(res.status, 404, `GET ${path} as ${caller} answered ${res.status}: ${res.text}`);
        assertError(res, 404, 'Not Found');
        assertNoProfile(res, alice, bob, administrator);
      }
    }
  });

  it("rejects a token whose payload was swapped for another user's", SLOW, async () => {
    const mine = (await login(alice)).accessToken;
    const theirs = (await login(bob)).accessToken;
    const [header, , signature] = mine.split('.');
    const forged = `${header}.${theirs.split('.')[1]}.${signature}`;

    const res = await getProfile(forged);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoProfile(res, alice, bob);
  });
});

describe('GET /api/users/me/profile: authentication', () => {
  let student;
  let session;
  const valid = (options) => signAccess(student.id, { sid: session, ...options });

  before(async () => {
    student = await createUser('student', { fullName: 'Guarded Student' });
    // A hand-signed token is only accepted if it belongs to a live session
    session = await startSession(student);
  }, SLOW);

  it('refuses no role: all four get 200', VERY_SLOW, async () => {
    for (const role of ROLES) {
      const user = await createUser(role);
      const res = await profileOf(user);
      assert.equal(res.status, 200, `${role} got ${res.status}: ${res.text}`);
      assert.equal(res.body.profile.role, role);
      assert.equal(res.body.profile.gucEmail, user.gucEmail);
    }
  });

  it('accepts a hand-signed token (the control for the rejections below)', SLOW, async () => {
    const res = await getProfile(valid());
    assertOk(res);
    assert.deepEqual(res.body, studentBody(student, { scheduleStatus: 'Schedule Not Assigned' }));
  });

  describe('answers 401 { message } for', () => {
    // Headers are built when the test runs, once the account and its session exist
    const rejected = [
      ['no Authorization header', () => null],
      ['an empty Authorization header', () => ''],
      ['the Bearer scheme with no token', () => 'Bearer'],
      ['a garbage token', () => 'Bearer not-a-real-token'],
      ['a garbage token shaped like a JWT', () => 'Bearer aaaa.bbbb.cccc'],
      ['a valid token sent under the Basic scheme', () => `Basic ${valid()}`],
      ['a valid token sent with no scheme', () => valid()],
      ['a token signed with a different secret', () => `Bearer ${valid({ secret: 'a-different-secret' })}`],
      ['a token signed with the refresh secret', () => `Bearer ${valid({ secret: process.env.JWT_REFRESH_SECRET })}`],
      ['a valid token with its signature cut off', () => `Bearer ${valid().split('.').slice(0, 2).join('.')}.`],
      ['a token that expired 90 seconds ago', () => `Bearer ${valid({ expiresIn: -90 })}`],
      ['a token that names no session', () => `Bearer ${signAccess(student.id)}`],
      [
        'a token for an account that does not exist',
        () => `Bearer ${signAccess(new mongoose.Types.ObjectId(), { sid: session })}`,
      ],
    ];

    for (const [name, header] of rejected) {
      it(name, SLOW, async () => {
        const value = header();
        const req = api().get(PROFILE);
        const res = await (value === null ? req : req.set('Authorization', value));
        assertError(res, 401, UNAUTHENTICATED);
        assertNoProfile(res, student);
      });
    }

    it('a valid token sent anywhere but the Authorization header', SLOW, async () => {
      const token = valid();
      const inQuery = await api().get(PROFILE).query({ access_token: token, token });
      const inCookie = await api().get(PROFILE).set('Cookie', `accessToken=${token}; token=${token}`);
      const inBody = await api().get(PROFILE).send({ accessToken: token, token });
      for (const res of [inQuery, inCookie, inBody]) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoProfile(res, student);
      }
    });

    it('a refresh token presented as the access token, or sent as the cookie alone', SLOW, async () => {
      const user = await createUser('student');
      const { refreshToken } = await login(user);
      for (const res of [
        await getProfile(refreshToken),
        await api().get(PROFILE).set('Cookie', `refreshToken=${refreshToken}`),
      ]) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoProfile(res, user);
      }
    });

    it('a HEAD request without a token', SLOW, async () => {
      assert.equal((await api().head(PROFILE)).status, 401);
    });
  });

  it('rejects the token on the very next request after logout', SLOW, async () => {
    const user = await createUser('advisor');
    const { accessToken, refreshToken } = await login(user);
    assert.equal((await getProfile(accessToken)).status, 200);

    assert.equal((await logoutWith(refreshToken)).status, 204);
    const res = await getProfile(accessToken);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoProfile(res, user);
  });

  it('keeps a second session of the same user working when the first logs out', SLOW, async () => {
    const user = await createUser('student');
    const laptop = await login(user);
    const phone = await login(user);
    assert.deepEqual((await getProfile(laptop.accessToken)).body, (await getProfile(phone.accessToken)).body);

    assert.equal((await logoutWith(laptop.refreshToken)).status, 204);

    assertError(await getProfile(laptop.accessToken), 401, UNAUTHENTICATED);
    const res = await getProfile(phone.accessToken);
    assertOk(res);
    assert.deepEqual(res.body, studentBody(user, { scheduleStatus: 'Schedule Not Assigned' }));
  });

  for (const role of ROLES) {
    it(`rejects a still-valid token as soon as the ${role} account is deactivated`, SLOW, async () => {
      const user = await createUser(role);
      const { accessToken } = await login(user);
      assert.equal((await getProfile(accessToken)).status, 200);

      await updateUser(user, { isActive: false });
      const res = await getProfile(accessToken);

      assertError(res, 401, UNAUTHENTICATED);
      assertNoProfile(res, user);

      await updateUser(user, { isActive: true });
      assert.equal((await getProfile(accessToken)).status, 200);
    });
  }

  it('rejects an account that was deactivated before the token was signed', SLOW, async () => {
    const user = await createUser('student', { isActive: false });
    const token = signAccess(user.id, { sid: await startSession(user) });

    const res = await getProfile(token);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoProfile(res, user);
  });
});

describe('GET /api/users/me/profile: nothing sensitive leaks', () => {
  // Checks the keys at every depth, then the raw text for the values that must never travel
  async function assertNothingLeaks(res, accounts) {
    const keys = allKeys(res.body);
    for (const hidden of HIDDEN_KEYS) {
      assert.equal(keys.includes(hidden), false, `"${hidden}" is a key in the body`);
      assert.equal(res.text.includes(`"${hidden}"`), false, `"${hidden}" appears in the raw body`);
    }
    assert.equal(res.text.includes(PASSWORD), false, 'the password is in the body');
    const headers = JSON.stringify(res.headers);
    for (const account of accounts) {
      const stored = await storedUser(account);
      assert.match(stored.password, /^\$2[aby]\$10\$.{53}$/, 'the fixture has no hash that could leak');
      assert.equal(res.text.includes(stored.password), false, `the password hash of ${account.gucEmail} is in the body`);
      assert.equal(res.text.includes(account.id), false, `the id of ${account.gucEmail} is in the body`);
      assert.equal(headers.includes(stored.password), false, 'a password hash is in a response header');
      assert.equal(headers.includes(account.id), false, `the id of ${account.gucEmail} is in a response header`);
    }
    assert.equal(res.headers['set-cookie'], undefined, 'reading a profile set a cookie');
  }

  for (const role of STAFF_ROLES) {
    it(`shows a ${role} no key beyond fullName, gucEmail and role`, SLOW, async () => {
      const user = await createUser(role);

      const res = await profileOf(user);

      assertOk(res);
      assert.deepEqual(allKeys(res.body).sort(), ['profile', ...STAFF_KEYS].sort());
      await assertNothingLeaks(res, [user]);
    });
  }

  it('shows a normal student no key beyond the ten profile fields', SLOW, async () => {
    const student = await createUser('student', { advisorId: staff.advisor._id });

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(allKeys(res.body).sort(), ['profile', ...STUDENT_KEYS].sort());
    await assertNothingLeaks(res, [student, staff.advisor]);
  });

  it('shows of the assigned advisor only the name and email, and nothing of the advisor history', SLOW, async () => {
    const advisor = await createUser('advisor', { inAdvisingSystem: true });
    const previous = await createUser('advisor', { fullName: 'Previous Advisor' });
    const student = await createUser('student', {
      studentType: 'advising',
      advisorId: advisor._id,
      advisorHistory: [
        { advisor: previous._id, assignedBy: staff.coordinator._id },
        { advisor: advisor._id, assignedBy: staff.coordinator._id },
      ],
    });
    const stored = await storedUser(student);
    assert.equal(stored.advisorHistory.length, 2, 'the fixture has no advisor history that could leak');

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['profile']);
    assert.deepEqual(Object.keys(res.body.profile).sort(), [...STUDENT_KEYS].sort());
    assert.deepEqual(Object.keys(res.body.profile.assignedAdvisor).sort(), ADVISOR_KEYS);
    assert.deepEqual(allKeys(res.body).sort(), ['profile', ...STUDENT_KEYS, ...ADVISOR_KEYS].sort());
    await assertNothingLeaks(res, [student, advisor, previous, staff.coordinator]);
    assertNoProfile({ body: {}, text: res.text }, previous, staff.coordinator);
  });

  it('writes nothing: a profile request sends only reads to the database', SLOW, async () => {
    const student = await createUser('student', { studentType: 'advising', advisorId: staff.advisor._id });
    await addRow('Schedule', student, { status: 'Draft' });
    const { accessToken } = await login(student);
    const reads = ['find', 'aggregate', 'count', 'distinct', 'getMore'];
    const writes = () =>
      Object.fromEntries(
        Object.entries(commandsByDatabase()[TEST_DB_NAME] ?? {}).filter(([name]) => !reads.includes(name))
      );
    const finds = () => commandsByDatabase()[TEST_DB_NAME]?.find ?? 0;

    const writesBefore = writes();
    const findsBefore = finds();
    const res = await getProfile(accessToken);

    assertOk(res);
    assert.ok(finds() > findsBefore, 'no read was recorded, so the command log is not working');
    assert.deepEqual(writes(), writesBefore);
    assert.equal(outbox.length, 0, 'an email was sent');
  });
});

describe('GET /api/users/me/profile: freshness', () => {
  it("shows a changed major, semester, standing and name on the student's next request", SLOW, async () => {
    const student = await createUser('student', { major: 'CSEN', currentSemester: 5 });
    const { accessToken } = await login(student);
    const first = await getProfile(accessToken);
    assert.equal(first.body.profile.major, 'CSEN');

    await updateUser(student, { major: 'DMET' });
    const afterMajor = await getProfile(accessToken);
    assert.deepEqual(afterMajor.body, {
      profile: { ...first.body.profile, major: 'DMET' },
    });

    await updateUser(student, { currentSemester: 6, academicStanding: 'probation', fullName: 'Renamed Student' });
    const afterRest = await getProfile(accessToken);
    assert.deepEqual(afterRest.body, {
      profile: {
        ...first.body.profile,
        major: 'DMET',
        currentSemester: 6,
        academicStanding: 'probation',
        fullName: 'Renamed Student',
      },
    });
  });

  it("shows the advisor's new name and email, a new advisor, and null once the advisor is removed", SLOW, async () => {
    const advisor = await createUser('advisor', { fullName: 'First Advisor' });
    const replacement = await createUser('advisor', { fullName: 'Second Advisor' });
    const student = await createUser('student', { studentType: 'advising', advisorId: advisor._id });
    const { accessToken } = await login(student);
    const shown = async () => {
      const res = await getProfile(accessToken);
      assertOk(res);
      return res.body.profile.assignedAdvisor;
    };

    assert.deepEqual(await shown(), { fullName: 'First Advisor', gucEmail: advisor.gucEmail });

    await updateUser(advisor, { fullName: 'Dr. Nour El-Sayed', gucEmail: 'nour.elsayed@guc.edu.eg' });
    assert.deepEqual(await shown(), { fullName: 'Dr. Nour El-Sayed', gucEmail: 'nour.elsayed@guc.edu.eg' });

    await updateUser(student, { advisorId: replacement._id });
    assert.deepEqual(await shown(), { fullName: 'Second Advisor', gucEmail: replacement.gucEmail });

    await updateUser(student, { $unset: { advisorId: 1 } });
    assert.equal(await shown(), null);

    await updateUser(student, { advisorId: advisor._id });
    assert.deepEqual(await shown(), { fullName: 'Dr. Nour El-Sayed', gucEmail: 'nour.elsayed@guc.edu.eg' });
  });

  // Every other test stores advisorId on the student directly. This one goes through the
  // endpoint that really writes it, so it fails if an assignment is kept where the profile does not read.
  it('shows the advisor a coordinator assigns through PUT /api/advisors/students/:studentId', SLOW, async () => {
    const first = await createUser('advisor', { fullName: 'Assigned First', inAdvisingSystem: true });
    const second = await createUser('advisor', { fullName: 'Assigned Second', inAdvisingSystem: true });
    const student = await createUser('student', { studentType: 'advising' });
    const { accessToken } = await login(student);
    const coordinatorToken = (await login(staff.coordinator)).accessToken;
    const assign = async (advisor) => {
      const res = await api()
        .put(`/api/advisors/students/${student.id}`)
        .set('Authorization', `Bearer ${coordinatorToken}`)
        .send({ advisorId: advisor.id });
      assert.equal(res.status, 200, `the setup step, assigning an advisor, answered ${res.status}: ${res.text}`);
    };
    const expected = (assignedAdvisor) => studentBody(student, { assignedAdvisor, scheduleStatus: 'Not Started' });

    assert.deepEqual((await getProfile(accessToken)).body, expected(null));

    await assign(first);
    assert.deepEqual((await getProfile(accessToken)).body, expected(first));

    await assign(second);
    const res = await getProfile(accessToken);
    assertOk(res);
    assert.deepEqual(res.body, expected(second));
    // The advisor who was replaced is no longer part of the profile in any form
    assertNoProfile({ body: {}, text: res.text }, first);
  });

  it("shows a staff member's new name and role on the next request", SLOW, async () => {
    const user = await createUser('advisor', { fullName: 'Before Rename' });
    const { accessToken } = await login(user);
    assert.deepEqual((await getProfile(accessToken)).body, staffBody(user));

    await updateUser(user, { fullName: 'After Rename', role: 'coordinator' });
    const res = await getProfile(accessToken);

    assertOk(res);
    assert.deepEqual(res.body, { profile: { fullName: 'After Rename', gucEmail: user.gucEmail, role: 'coordinator' } });
  });

  it('never answers a conditional request with a stale 304 once the profile changed', SLOW, async (t) => {
    const student = await createUser('student', { studentType: 'advising', major: 'CSEN' });
    const { accessToken } = await login(student);
    const first = await getProfile(accessToken);
    assertOk(first);
    const { etag } = first.headers;
    t.diagnostic(`ETag: ${etag ?? '(not set)'}; Cache-Control: ${first.headers['cache-control'] ?? '(not set)'}`);
    if (!etag) return;

    const unchanged = await getProfile(accessToken).set('If-None-Match', etag);
    t.diagnostic(`If-None-Match with the current ETag answers ${unchanged.status}`);
    assert.ok([200, 304].includes(unchanged.status), `an unchanged profile answered ${unchanged.status}`);

    // A stored field changes
    await updateUser(student, { major: 'DMET' });
    const afterStored = await getProfile(accessToken).set('If-None-Match', etag);
    assert.equal(afterStored.status, 200, 'a changed major was answered from the cache');
    assert.equal(afterStored.body.profile.major, 'DMET');

    // Only the derived status changes; nothing on the user document does
    await addRow('Schedule', student, { status: 'Draft' });
    const afterDerived = await getProfile(accessToken).set('If-None-Match', afterStored.headers.etag);
    assert.equal(afterDerived.status, 200, 'a changed schedule status was answered from the cache');
    assert.equal(afterDerived.body.profile.scheduleStatus, 'Draft');
  });
});

describe('GET /api/users/me/profile: other methods on the path', () => {
  it('answers POST, PUT, PATCH and DELETE with 404 { message: "Not Found" } and changes nothing', VERY_SLOW, async () => {
    const student = await createUser('student', { major: 'CSEN' });
    const { accessToken } = await login(student);
    const before = await getProfile(accessToken);
    assertOk(before);
    const changes = { major: 'HACKED', fullName: 'Changed', role: 'administrator', isActive: false };

    for (const method of ['post', 'put', 'patch', 'delete']) {
      const anonymous = await api()[method](PROFILE);
      const loggedIn = await api()[method](PROFILE).set('Authorization', `Bearer ${accessToken}`);
      const withBody = await api()[method](PROFILE).set('Authorization', `Bearer ${accessToken}`).send(changes);
      for (const res of [anonymous, loggedIn, withBody]) {
        assert.equal(res.status, 404, `${method.toUpperCase()} answered ${res.status}: ${res.text}`);
        assertError(res, 404, 'Not Found');
        assertNoProfile(res, student);
      }
    }

    const after = await getProfile(accessToken);
    assertOk(after);
    assert.deepEqual(after.body, before.body);
    const stored = await storedUser(student);
    assert.equal(stored.major, 'CSEN');
    assert.equal(stored.fullName, student.fullName);
    assert.equal(stored.role, 'student');
    assert.equal(stored.isActive, true);
  });
});

describe('GET /api/users/me/profile: cases the contract does not spell out', () => {
  it('answers 200 with a null advisor when the stored advisor id matches no account', SLOW, async () => {
    const student = await createUser('student', {
      studentType: 'advising',
      advisorId: new mongoose.Types.ObjectId(),
    });

    const res = await profileOf(student);

    assertOk(res);
    assert.deepEqual(res.body, studentBody(student, { assignedAdvisor: null, scheduleStatus: 'Not Started' }));
  });

  it('keeps the contract shape when the assigned advisor is deactivated (which value is reported, not asserted)', SLOW, async (t) => {
    const advisor = await createUser('advisor', { fullName: 'Deactivated Advisor', isActive: false });
    const student = await createUser('student', { studentType: 'advising', advisorId: advisor._id });

    const res = await profileOf(student);

    assertOk(res);
    const shown = res.body.profile.assignedAdvisor;
    assert.deepEqual(Object.keys(res.body.profile).sort(), [...STUDENT_KEYS].sort());
    if (shown !== null) assert.deepEqual(shown, { fullName: advisor.fullName, gucEmail: advisor.gucEmail });
    t.diagnostic(`a deactivated advisor is shown as ${JSON.stringify(shown)}`);
  });

  // The sheet says "assigned Advisor when applicable" and does not say whether these two still count
  it('keeps the contract shape when the assigned advisor left the advising system or stopped being an advisor (which value is reported, not asserted)', SLOW, async (t) => {
    const removed = await createUser('advisor', { fullName: 'Removed From Advising', inAdvisingSystem: true });
    const promoted = await createUser('advisor', { fullName: 'Promoted To Coordinator', inAdvisingSystem: true });
    const cases = [
      // Removing an advisor from the advising system clears this flag and leaves their students as they are
      ['an advisor removed from the advising system', removed, { inAdvisingSystem: false }],
      ['an account whose role is no longer advisor', promoted, { role: 'coordinator' }],
    ];

    for (const [name, advisor, change] of cases) {
      const student = await createUser('student', { studentType: 'advising', advisorId: advisor._id });
      await updateUser(advisor, change);

      const res = await profileOf(student);

      assertOk(res);
      const shown = res.body.profile.assignedAdvisor;
      assert.deepEqual(Object.keys(res.body.profile).sort(), [...STUDENT_KEYS].sort());
      if (shown !== null) assert.deepEqual(shown, { fullName: advisor.fullName, gucEmail: advisor.gucEmail });
      t.diagnostic(`${name} is shown as ${JSON.stringify(shown)}`);
    }
  });

  it('adds no key when a student record lacks a field (what happens to the missing key is reported, not asserted)', SLOW, async (t) => {
    const student = await createUser('student');
    // The model requires these, so only data written around it (an import, an update query) can lack them
    await updateUser(student, { $unset: { major: 1, academicStanding: 1 } });

    const res = await profileOf(student);

    assertOk(res);
    const keys = Object.keys(res.body.profile);
    assert.deepEqual(keys.filter((key) => !STUDENT_KEYS.includes(key)), []);
    const shown = (key) => (key in res.body.profile ? JSON.stringify(res.body.profile[key]) : 'left out of the body');
    t.diagnostic(`major is ${shown('major')}; academicStanding is ${shown('academicStanding')}`);
  });

  it('returns a name with non-ASCII characters and punctuation unchanged', SLOW, async () => {
    const fullName = 'Zeyad O\'Connor-El Sayed "Zizo" محمد <b>';
    const advisor = await createUser('advisor', { fullName });
    const student = await createUser('student', { fullName, studentType: 'advising', advisorId: advisor._id });

    const asStudent = await profileOf(student);
    const asAdvisor = await profileOf(advisor);

    assert.match(asStudent.headers['content-type'], /^application\/json/);
    assert.equal(asStudent.body.profile.fullName, fullName);
    assert.equal(asStudent.body.profile.assignedAdvisor.fullName, fullName);
    assert.deepEqual(asAdvisor.body, { profile: { fullName, gucEmail: advisor.gucEmail, role: 'advisor' } });
  });

  // White box: it relies on the service looking the account up itself, after the auth middleware has
  it('answers 404 { message: "User not found" } if the account vanishes after the token check', SLOW, async (t) => {
    const user = await createUser('student');
    const { accessToken } = await login(user);
    const { findById } = User;
    let lookups = 0;
    t.mock.method(User, 'findById', function findByIdOnceThenGone(id, ...rest) {
      lookups += 1;
      // The first lookup is the auth middleware's; from the second on the account no longer exists
      return findById.call(this, lookups === 1 ? id : new mongoose.Types.ObjectId(), ...rest);
    });

    const res = await getProfile(accessToken);
    t.mock.restoreAll();

    assert.ok(lookups >= 2, `the account was looked up ${lookups} time(s), so nothing was simulated`);
    assertError(res, 404, 'User not found');
    assertNoProfile(res, user);
  });
});

// Not written with this feature, but mounting the users router made it reachable for the first time.
// This only confirms it is guarded; it is not a test of the endpoint.
describe('smoke check only: PATCH /api/users/:id/status is guarded', () => {
  const setStatus = (id, body, accessToken) => {
    const req = api().patch(`/api/users/${id}/status`);
    if (accessToken) req.set('Authorization', `Bearer ${accessToken}`);
    return body === undefined ? req : req.send(body);
  };
  const isActive = async (user) => (await storedUser(user)).isActive;

  it('answers 401 without a valid token and leaves the account active', SLOW, async () => {
    const target = await createUser('student');

    assertError(await setStatus(target.id, { isActive: false }), 401, UNAUTHENTICATED);
    assertError(await setStatus(target.id, { isActive: false }, 'not-a-real-token'), 401, UNAUTHENTICATED);

    assert.equal(await isActive(target), true);
  });

  for (const role of ['student', 'advisor', 'coordinator']) {
    it(`answers 403 { message: "Forbidden" } to a ${role} and leaves the account active`, SLOW, async () => {
      const caller = await createUser(role);
      const target = await createUser('advisor');
      const { accessToken } = await login(caller);

      assertError(await setStatus(target.id, { isActive: false }, accessToken), 403, 'Forbidden');
      assertError(await setStatus(caller.id, { isActive: false }, accessToken), 403, 'Forbidden');
      // Not even with a body that would fail validation: the role is checked first
      assertError(await setStatus(target.id, {}, accessToken), 403, 'Forbidden');

      assert.equal(await isActive(target), true);
      assert.equal(await isActive(caller), true);
    });
  }

  it('answers 400 to an administrator who sends an invalid body', SLOW, async () => {
    const admin = await createUser('administrator');
    const target = await createUser('student');
    const { accessToken } = await login(admin);

    for (const body of [{}, { isActive: 'maybe' }, { isActive: null }, { active: false }, [false]]) {
      const res = await setStatus(target.id, body, accessToken);
      assert.equal(res.status, 400, `${JSON.stringify(body)} answered ${res.status}: ${res.text}`);
      assertError(res, 400);
    }
    const malformed = await api()
      .patch(`/api/users/${target.id}/status`)
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Content-Type', 'application/json')
      .send('{"isActive": ');
    assertError(malformed, 400);

    assert.equal(await isActive(target), true);
  });

  it('answers 400 to an administrator who sends no body at all', SLOW, async () => {
    const admin = await createUser('administrator');
    const target = await createUser('student');
    const { accessToken } = await login(admin);

    const res = await setStatus(target.id, undefined, accessToken);

    assertError(res, 400);
    assert.equal(await isActive(target), true);
  });

  it('lets an administrator deactivate and reactivate an account', SLOW, async (t) => {
    const admin = await createUser('administrator');
    const target = await createUser('student');
    const adminToken = (await login(admin)).accessToken;
    const targetToken = (await login(target)).accessToken;
    const before = await getProfile(targetToken);
    assertOk(before);

    const off = await setStatus(target.id, { isActive: false }, adminToken);
    assert.equal(off.status, 200, off.text);
    assert.equal(await isActive(target), false);
    assertError(await getProfile(targetToken), 401, UNAUTHENTICATED);
    assertError(await api().post('/api/auth/login').send({ email: target.gucEmail, password: PASSWORD }), 403);

    const on = await setStatus(target.id, { isActive: true }, adminToken);
    assert.equal(on.status, 200, on.text);
    assert.equal(await isActive(target), true);
    const after = await profileOf(target);
    assertOk(after);
    assert.deepEqual(after.body, before.body);

    t.diagnostic(`response body keys: ${JSON.stringify(allKeys(off.body))}`);
    t.diagnostic(`the token issued before the deactivation answers ${(await getProfile(targetToken)).status} afterwards`);
  });
});

describe('database safety, checked last', () => {
  it('sent every command of the run to Timeplex_test', () => {
    const commands = commandsByDatabase();
    assert.ok(commands.Timeplex_test?.insert > 0, 'no write was recorded, so the command log is not working');
    // admin only ever receives the driver's own session housekeeping, never data commands
    const others = Object.keys(commands).filter((name) => name !== 'Timeplex_test' && name !== 'admin');
    assert.deepEqual(others, []);
  });

  it('sent no email', () => {
    assert.equal(outbox.length, 0);
  });
});
