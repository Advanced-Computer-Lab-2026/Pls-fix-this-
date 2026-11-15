// API tests for GET /api/dashboard (req 122: the Coordinator's pending-work dashboard).
// Run against Timeplex_test. Requests of modules not on this branch (Team 4's swaps, Team 5's removals
// and graduation plans, Team 2's exit exams) use small stand-ins with the same model and field names:
// the dashboard looks those models up by name, so it reads these exactly as it reads the real ones.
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
const URL = '/api/dashboard';
const { ObjectId } = mongoose.Schema.Types;

const standIn = (name, fields) =>
  mongoose.models[name] ?? mongoose.model(name, new mongoose.Schema({ student: { type: ObjectId, required: true }, ...fields }, { timestamps: true }));
const SwapRequest = standIn('SwapRequest', { status: String, completedBy: ObjectId, completedAt: Date });
const MandatoryRemovalRequest = standIn('MandatoryRemovalRequest', { status: String });
const ExitExamRequest = standIn('ExitExamRequest', { decision: String });
const GraduationPlan = standIn('GraduationPlan', { status: String });

// Written straight to the collection: when the real model is registered (once the other modules are
// merged), its required fields do not matter here, because the dashboard only reads these fields
const insert = (Model, doc) => {
  const now = new Date();
  return Model.collection.insertOne({ createdAt: now, updatedAt: now, ...doc });
};

const users = {};
const tokens = {};
const get = (query = '', who = 'coordinator') => {
  const req = api().get(`${URL}${query}`);
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.hoda = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.karim = await createUser('advisor', { fullName: 'Karim Advisor', inAdvisingSystem: true });

  // Normal students: an open swap, a completed one (A and the student B who completed it), none
  users.n1 = await createUser('student', { studentId: '58-5001' });
  users.n2 = await createUser('student', { studentId: '58-5002' });
  users.n3 = await createUser('student', { studentId: '58-5003' });
  users.n4 = await createUser('student', { studentId: '58-5004' });
  await insert(SwapRequest, { student: users.n1._id, status: 'Open' });
  await insert(SwapRequest, { student: users.n2._id, status: 'Completed', completedBy: users.n3._id, completedAt: new Date() });

  // Advising students
  const advising = (studentId, advisor) =>
    createUser('student', { studentType: 'advising', studentId, ...(advisor && { advisorId: advisor._id }) });
  users.a1 = await advising('58-6001', users.hoda);   // pending extra hours
  users.a2 = await advising('58-6002', users.hoda);   // pending mandatory removal + exit exam
  users.a3 = await advising('58-6003', users.karim);  // submitted graduation plan
  users.a4 = await advising('58-6004', users.karim);  // nothing waiting
  users.a5 = await advising('58-6005', null);         // no Advisor
  users.inactive = await createUser('student', { studentType: 'advising', studentId: '58-6009', isActive: false });

  await ExtraHoursRequest.create({
    student: users.a1._id, requestedBy: users.hoda._id, term: new mongoose.Types.ObjectId(),
    courses: [{ course: new mongoose.Types.ObjectId(), courseCode: 'CSEN 401', creditHours: 2, isRepeated: false }],
    eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: false },
  });
  await insert(MandatoryRemovalRequest, { student: users.a2._id, status: 'Pending' });
  await insert(MandatoryRemovalRequest, { student: users.a4._id, status: 'Approved' }); // decided: not waiting
  await insert(ExitExamRequest, { student: users.a2._id, decision: 'Pending' });
  await insert(GraduationPlan, { student: users.a3._id, status: 'Submitted' });
  await insert(GraduationPlan, { student: users.a4._id, status: 'Draft' }); // private draft: not waiting

  for (const who of ['coordinator', 'hoda']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

const byStatus = (group) => Object.fromEntries(group.statuses.map((s) => [s.status, s.count]));

describe('req 122: the pending-work dashboard', () => {
  it('sums up every active student and the requests waiting', SLOW, async () => {
    const res = await get();
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.data.summary, { totalStudents: 9, withPendingRequests: 3, pendingRequests: 4 });
  });

  it('groups by student type with derived statuses, including both students of a completed swap', SLOW, async () => {
    const { byStudentType: [normal, advising] } = (await get()).body.data;
    assert.equal(normal.total, 4);
    assert.deepEqual(byStatus(normal), {
      'Schedule Not Assigned': 1, 'Schedule Assigned': 0, 'Swap Request Open': 1,
      'Swap Completed': 2, 'Swap Withdrawn': 0, 'Swap Expired': 0,
    });
    assert.equal(advising.total, 5);
    assert.equal(byStatus(advising)['Pending Approval'], 1);
    assert.equal(byStatus(advising)['Not Started'], 4);
  });

  it('groups by request type', SLOW, async () => {
    const { byRequestType } = (await get()).body.data;
    assert.deepEqual(Object.fromEntries(byRequestType.map((t) => [t.type, t.count])), {
      slot_change: 0, mandatory_removal: 1, extra_hours: 1, exit_exam: 1, graduation_plan: 1,
    });
  });

  it('groups advising students by Advisor', SLOW, async () => {
    const { byAdvisor } = (await get()).body.data;
    assert.deepEqual(byAdvisor.map((g) => [g.advisor?.fullName ?? null, g.total, g.withPendingRequests]), [
      ['Hoda Advisor', 2, 2],
      ['Karim Advisor', 2, 1],
      [null, 1, 0],
    ]);
    assert.deepEqual(byAdvisor[0].pendingRequests.map((p) => p.type), ['mandatory_removal', 'extra_hours', 'exit_exam']);
  });

  it('lists each student with status, blocking step and requests waiting; waiting ones first', SLOW, async () => {
    const { body } = await get('?studentType=advising');
    assert.equal(body.pagination.total, 5);
    const [first] = body.data.students;
    assert.equal(first.studentId, '58-6002');
    assert.deepEqual(first.pendingRequestTypes, ['mandatory_removal', 'exit_exam']);
    assert.equal(first.workflowStatus, 'Not Started');
    assert.equal(first.blockingStep, 'Advisor must create a draft schedule');
    assert.equal(first.advisor.fullName, 'Hoda Advisor');
    const a1 = body.data.students.find((s) => s.studentId === '58-6001');
    assert.equal(a1.workflowStatus, 'Pending Approval');
    assert.equal(a1.blockingStep, 'Coordinator must approve or reject the extra-hours request');
    assert.ok(!body.data.students.some((s) => s.studentId === '58-6009')); // deactivated
  });

  it('narrows the list to one group', SLOW, async () => {
    const ids = async (query) => (await get(query)).body.data.students.map((s) => s.studentId).sort();
    assert.deepEqual(await ids('?requestType=graduation_plan'), ['58-6003']);
    assert.deepEqual(await ids(`?advisor=${users.karim._id}`), ['58-6003', '58-6004']);
    assert.deepEqual(await ids('?advisor=none&studentType=advising'), ['58-6005']);
    assert.deepEqual(await ids('?status=Swap%20Completed'), ['58-5002', '58-5003']);
    assert.deepEqual(await ids('?pendingOnly=true'), ['58-6001', '58-6002', '58-6003']);
    const page = await get('?limit=2&page=2');
    assert.equal(page.body.data.students.length, 2);
    assert.equal(page.body.pagination.totalPages, 5);
  });

  it('is only for Coordinators, and validates the filters', SLOW, async () => {
    assertError(await get('', 'hoda'), 403);
    assertError(await get('', null), 401);
    assertError(await get('?requestType=coffee'), 400);
    assertError(await get('?status=Done'), 400);
    assertError(await get('?advisor=abc'), 400);
  });
});
