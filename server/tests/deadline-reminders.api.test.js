// API tests for req 121: Advisors and Coordinators get reminders before the advising deadline for
// advising schedules that are still open. Run against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { runDeadlineReminders } from '../src/modules/deadline-reminders/deadline-reminders.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/deadline-reminders';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const users = {};
const tokens = {};
const terms = {};
const now = new Date();
const at = (ms) => new Date(now.getTime() + ms);

// A term whose advising deadline is `advisingIn` from now (the other dates around it)
const createTerm = (academicYear, season, advisingIn) => AcademicTerm.create({
  academicYear, season,
  startDate: at(-30 * DAY), endDate: at(90 * DAY), teachingStartDate: at(-20 * DAY), teachingEndDate: at(80 * DAY),
  registrationStartDate: at(-40 * DAY), registrationEndDate: at(-31 * DAY),
  advisingDeadline: at(advisingIn), swapDeadline: at(advisingIn),
});

const notesOf = async (user) => (await Notification.find({ user: user._id }).sort({ createdAt: 1 }).lean());

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.coordinator2 = await createUser('coordinator');
  users.inactiveCoordinator = await createUser('coordinator', { isActive: false });
  users.hoda = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });
  users.karim = await createUser('advisor', { fullName: 'Karim Advisor', inAdvisingSystem: true });

  // Winter: deadline in 2.5 days (3-day reminder due). Spring: deadline in 20 days (nothing due).
  terms.winter = await createTerm('2026/2027', 'Winter', 2.5 * DAY);
  terms.spring = await createTerm('2026/2027', 'Spring', 20 * DAY);

  const advising = (studentId, advisor) =>
    createUser('student', { studentType: 'advising', studentId, ...(advisor && { advisorId: advisor._id }) });
  users.s1 = await advising('58-1001', users.hoda);   // Not Started: open
  users.s2 = await advising('58-1002', users.hoda);   // Draft: open
  users.s3 = await advising('58-1003', users.karim);  // Processed: closed
  users.s4 = await advising('58-1004', null);         // no Advisor: counted for the Coordinators only
  users.normal = await createUser('student', { studentId: '58-3001' });

  const Schedule = mongoose.models.Schedule;
  await Schedule.create({ student: users.s2._id, termId: terms.winter._id, studentType: 'advising', status: 'Draft' });
  await Schedule.create({ student: users.s3._id, termId: terms.winter._id, studentType: 'advising', status: 'Processed' });

  for (const who of ['coordinator', 'hoda']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 121: reminders before the advising deadline', () => {
  it('reminds each Advisor of their open schedules, and every active Coordinator of all of them', SLOW, async () => {
    const { terms: done } = await runDeadlineReminders(now);
    assert.equal(done.length, 1);
    assert.equal(done[0].term.name, 'Winter 2026/2027');
    assert.equal(done[0].daysBefore, 3);
    assert.equal(done[0].openSchedules, 3); // s1, s2, s4 (s3 is processed)
    assert.equal(done[0].advisorsReminded, 1); // Hoda; Karim's only student is processed
    assert.equal(done[0].coordinatorsReminded, 2);

    const [hodaNote] = await notesOf(users.hoda);
    assert.equal(hodaNote.title, 'Advising deadline in 3 days');
    assert.match(hodaNote.message, /^The Winter 2026\/2027 advising deadline is in 3 days \(/);
    assert.match(hodaNote.message, /2 schedules of your advising students are still open: 58-1001 \(Not Started\), 58-1002 \(Draft\)\.$/);
    assert.deepEqual(await notesOf(users.karim), []);

    for (const coordinator of [users.coordinator, users.coordinator2]) {
      const [note] = await notesOf(coordinator);
      assert.match(note.message, /3 advising schedules are still open across 1 Advisor \((Not Started: 2, Draft: 1)\)\.$/);
    }
    assert.deepEqual(await notesOf(users.inactiveCoordinator), []);
    assert.deepEqual(await notesOf(users.normal), []);
  });

  it('never sends the same reminder twice (the job runs every 6 hours)', SLOW, async () => {
    assert.deepEqual((await runDeadlineReminders(at(6 * HOUR))).terms, []);
    assert.equal((await notesOf(users.hoda)).length, 1);
  });

  it('sends the 1-day reminder later, without the schedules processed meanwhile', SLOW, async () => {
    await mongoose.models.Schedule.updateOne({ student: users.s2._id }, { status: 'Processed' });
    const { terms: done } = await runDeadlineReminders(at(1.8 * DAY));
    assert.equal(done[0].daysBefore, 1);
    assert.equal(done[0].openSchedules, 2);
    const notes = await notesOf(users.hoda);
    assert.equal(notes.length, 2);
    assert.equal(notes[1].title, 'Advising deadline tomorrow');
    assert.match(notes[1].message, /1 schedule of your advising students is still open: 58-1001 \(Not Started\)\.$/);
  });

  it('sends nothing after the deadline', SLOW, async () => {
    assert.deepEqual((await runDeadlineReminders(at(3 * DAY))).terms, []);
  });
});

describe('req 121: staff run it now and see what was sent', () => {
  const as = (req, who) => (who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req);

  it('lists the reminders sent, newest first', SLOW, async () => {
    const res = await as(api().get(URL), 'coordinator');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.pagination.total, 6); // 2 rounds x (Hoda + 2 Coordinators)
    assert.equal(res.body.data[0].daysBefore, 1);
    assert.equal(res.body.data[0].term.name, 'Winter 2026/2027');
    assert.ok(['advisor', 'coordinator'].includes(res.body.data[0].recipientRole));
  });

  it('lets a Coordinator run the check now', SLOW, async () => {
    const res = await as(api().post(`${URL}/run`), 'coordinator');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.data.terms, []); // the 3-day reminder for Winter was already sent
  });

  it('is only for Coordinators and Administrators', SLOW, async () => {
    assertError(await as(api().post(`${URL}/run`), 'hoda'), 403);
    assertError(await as(api().get(URL), 'hoda'), 403);
    assertError(await as(api().get(URL), null), 401);
  });
});
