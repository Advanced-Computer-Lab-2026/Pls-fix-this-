// API tests for req 119: an Advisor is notified when assigned an advising student (through
// PUT /api/advisors/students/:studentId) and when an assigned student submits or withdraws a
// slot-change request (the functions Team 4's slot-changes service calls).
// Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import {
  notifyAdvisorAssigned, notifySlotChangeSubmitted, notifySlotChangeWithdrawn,
} from '../src/modules/staff-notifications/staff-notifications.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const users = {};
const tokens = {};

const notificationsOf = (user) => Notification.find({ user: user._id }).sort({ createdAt: 1 }).lean();

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.hoda = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.karim = await createUser('advisor', { fullName: 'Karim Advisor', inAdvisingSystem: true });
  users.omar = await createUser('student', { fullName: 'Omar Ali', studentId: '58-1001', studentType: 'advising' });
  users.unassigned = await createUser('student', { fullName: 'Sara', studentId: '58-1002', studentType: 'advising' });
  users.normal = await createUser('student', { studentId: '58-3001' });

  for (const who of ['coordinator', 'hoda', 'karim']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

const assign = (student, advisor) =>
  api()
    .put(`/api/advisors/students/${student._id}`)
    .set('Authorization', `Bearer ${tokens.coordinator}`)
    .send({ advisorId: String(advisor._id) });

describe('req 119: the Advisor is notified when assigned an advising student', () => {
  it('notifies the new Advisor once the assignment is saved', SLOW, async () => {
    const res = await assign(users.omar, users.hoda);
    assert.equal(res.status, 200, res.text);

    const [note] = await notificationsOf(users.hoda);
    assert.equal(note.title, 'New advising student assigned');
    assert.equal(note.message, 'Omar Ali (58-1001) has been assigned to you as an advising student.');
    assert.equal(note.read, false);
  });

  it('shows it in the Advisor\'s own notifications', SLOW, async () => {
    const res = await api().get('/api/notifications').set('Authorization', `Bearer ${tokens.hoda}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.notifications.map((n) => n.title), ['New advising student assigned']);
    const other = await api().get('/api/notifications').set('Authorization', `Bearer ${tokens.karim}`);
    assert.deepEqual(other.body.notifications, []);
  });

  it('notifies the new Advisor on a reassignment, and nobody when nothing changes', SLOW, async () => {
    assert.equal((await assign(users.omar, users.karim)).status, 200);
    assert.deepEqual((await notificationsOf(users.karim)).map((n) => n.title), ['New advising student assigned']);

    // Same advisor again: 409, so no new notification
    assert.equal((await assign(users.omar, users.karim)).status, 409);
    // A normal student cannot be assigned: 400, no notification
    assert.equal((await assign(users.normal, users.hoda)).status, 400);
    assert.equal((await notificationsOf(users.karim)).length, 1);
    assert.equal((await notificationsOf(users.hoda)).length, 1);
  });
});

describe('req 119: the Advisor is notified about slot-change requests (called by Team 4)', () => {
  // Omar is Karim's student now
  it('notifies the student\'s current Advisor when a request is submitted', SLOW, async () => {
    const note = await notifySlotChangeSubmitted({ studentId: users.omar._id, courseCode: 'CSEN 401', componentType: 'Tutorial' });
    assert.equal(String(note.user), String(users.karim._id));
    const [, latest] = await notificationsOf(users.karim);
    assert.equal(latest.title, 'Slot-change request submitted');
    assert.equal(latest.message,
      'Omar Ali (58-1001) submitted a slot-change request for the CSEN 401 tutorial. It is waiting for your response.');
  });

  it('notifies the Advisor when the request is withdrawn (ids as strings work too)', SLOW, async () => {
    await notifySlotChangeWithdrawn({ studentId: String(users.omar._id), courseCode: 'CSEN 401', componentType: 'Tutorial' });
    const titles = (await notificationsOf(users.karim)).map((n) => n.title);
    assert.deepEqual(titles, ['New advising student assigned', 'Slot-change request submitted', 'Slot-change request withdrawn']);
    // The previous Advisor is not told
    assert.equal((await notificationsOf(users.hoda)).length, 1);
  });

  it('sends nothing when the student has no Advisor or does not exist, and never throws', SLOW, async () => {
    const before = await Notification.countDocuments();
    assert.equal(await notifySlotChangeSubmitted({ studentId: users.unassigned._id, courseCode: 'CSEN 401' }), null);
    assert.equal(await notifySlotChangeSubmitted({ studentId: new mongoose.Types.ObjectId() }), null);
    // An invalid id would make the lookup fail: logged, not thrown
    mock.method(console, 'error', () => {});
    assert.equal(await notifySlotChangeWithdrawn({ studentId: 'not-an-id' }), null);
    assert.equal(await notifyAdvisorAssigned(null, users.omar), null);
    assert.equal(await Notification.countDocuments(), before);
  });

  it('notifyAdvisorAssigned also accepts the student\'s user id', SLOW, async () => {
    const note = await notifyAdvisorAssigned(users.hoda._id, users.unassigned._id);
    assert.equal(note.message, 'Sara (58-1002) has been assigned to you as an advising student.');
  });
});