// Req 117: the typed student notification service (notifyStudent / notifyStudents) and the lookup
// that finds who a new swap request is for. Runs against Timeplex_test.
import 'dotenv/config';
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { notifyStudent, notifyStudents, notifyUser } from '../src/modules/notifications/notifications.service.js';
import { findProcessedStudentsInGroups } from '../src/modules/schedules/schedules.service.js';
import { Schedule } from '../src/modules/schedules/schedules.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { createUser } from './helpers/authFixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const CONTENT = { title: 'Something happened', message: 'Details of what happened.' };
const notesOf = (user) => Notification.find({ user: user._id }).lean();

let normal;
let advising;
let advisor;

describe('notifyStudent / notifyStudents (req 117)', () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
    normal = await createUser('student', { studentType: 'normal' });
    advising = await createUser('student', { studentType: 'advising' });
    advisor = await createUser('advisor');
  }, VERY_SLOW);

  beforeEach(async () => {
    assertTestDb();
    await Notification.deleteMany({});
  });

  after(async () => {
    await dropTestDb();
  }, VERY_SLOW);

  it('stores the event type with the title and message', SLOW, async () => {
    const created = await notifyStudent(advising._id, 'extra_hours_decision', CONTENT);
    assert.equal(created.type, 'extra_hours_decision');
    const [stored, ...more] = await notesOf(advising);
    assert.deepEqual(more, []);
    assert.deepEqual(
      { type: stored.type, title: stored.title, message: stored.message, read: stored.read },
      { type: 'extra_hours_decision', ...CONTENT, read: false }
    );
  });

  it('only sends an event to the kind of student it is for', SLOW, async () => {
    const sent = await notifyStudents([normal._id, advising._id], 'swap_opened', CONTENT);
    assert.equal(sent.length, 1);
    assert.equal((await notesOf(normal)).length, 1);
    assert.deepEqual(await notesOf(advising), []);

    assert.equal(await notifyStudent(normal._id, 'payment_succeeded', CONTENT), null);
    assert.equal((await notesOf(normal)).length, 1);
  });

  it('sends a both-kinds event to either kind', SLOW, async () => {
    await notifyStudents([normal._id, advising._id], 'schedule_processed', CONTENT);
    assert.equal((await notesOf(normal)).length, 1);
    assert.equal((await notesOf(advising)).length, 1);
  });

  it('never sends a student event to staff, and sends each student one copy', SLOW, async () => {
    await notifyStudents([advisor._id, advising._id, String(advising._id), null], 'exit_exam_decision', CONTENT);
    assert.deepEqual(await notesOf(advisor), []);
    assert.equal((await notesOf(advising)).length, 1);
  });

  it('sends nothing, quietly, for no students or an unknown id', SLOW, async () => {
    assert.deepEqual(await notifyStudents([], 'swap_opened', CONTENT), []);
    assert.equal(await notifyStudent(new mongoose.Types.ObjectId(), 'swap_opened', CONTENT), null);
    assert.equal(await Notification.countDocuments(), 0);
  });

  it('logs a failed save instead of failing the action that sent it', SLOW, async () => {
    const insert = mock.method(Notification, 'insertMany', async () => { throw new Error('database is down'); });
    const logged = mock.method(console, 'error', () => {});
    try {
      assert.equal(await notifyStudent(advising._id, 'refund_issued', CONTENT), null);
      assert.equal(logged.mock.callCount(), 1);
      assert.match(logged.mock.calls[0].arguments[0], /"refund_issued".*database is down/);
    } finally {
      insert.mock.restore();
      logged.mock.restore();
    }
  });

  it('refuses an unknown event type, which is a programming error', SLOW, async () => {
    await assert.rejects(notifyStudent(advising._id, 'made_up', CONTENT), /Unknown student notification type: made_up/);
    await assert.rejects(notifyStudent(advising._id, 'general', CONTENT), /Unknown student notification type/);
  });

  it('notifyUser keeps working for staff, as a general notification', SLOW, async () => {
    const created = await notifyUser(advisor._id, CONTENT);
    assert.equal(created.type, 'general');
  });
});

describe('findProcessedStudentsInGroups (req 117: who a new swap request is for)', () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
  }, VERY_SLOW);

  after(async () => {
    await dropTestDb();
  }, VERY_SLOW);

  it('finds the normal students processed in the groups, in that term only', SLOW, async () => {
    assertTestDb();
    const term = new mongoose.Types.ObjectId();
    const otherTerm = new mongoose.Types.ObjectId();
    const [groupA, groupB, groupC] = [1, 2, 3].map(() => new mongoose.Types.ObjectId());
    const students = await Promise.all([1, 2, 3, 4, 5].map(() => createUser('student')));
    const [inA, inB, inC, draftInA, otherTermInA] = students;
    await Schedule.create([
      { student: inA._id, termId: term, studentType: 'normal', status: 'Processed', tutorialGroupId: groupA },
      { student: inB._id, termId: term, studentType: 'normal', status: 'Processed', tutorialGroupId: groupB },
      { student: inC._id, termId: term, studentType: 'normal', status: 'Processed', tutorialGroupId: groupC },
      { student: draftInA._id, termId: term, studentType: 'normal', status: 'Draft', tutorialGroupId: groupA },
      { student: otherTermInA._id, termId: otherTerm, studentType: 'normal', status: 'Processed', tutorialGroupId: groupA },
    ]);

    const found = await findProcessedStudentsInGroups(term, [groupA, groupB]);
    assert.deepEqual(found.map(String).sort(), [inA._id, inB._id].map(String).sort());
  });
});
