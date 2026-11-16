// Workflow status of both students in a completed whole-schedule swap (req 37): the requester (A)
// and the student who completed the request (B) both show "Swap Completed".
// Runs against Timeplex_test with a minimal stand-in for Team 4's SwapRequest model (Team 2's code
// looks models up by name, so it reads this one exactly as it reads Team 4's).
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { createUser } from './helpers/authFixtures.js';
import { loadWorkflowContext, pickSwapRequest } from '../src/modules/student_list/services/workflowContext.service.js';
import { calculateWorkflowStatus } from '../src/modules/student_list/services/workflowStatus.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const { ObjectId } = mongoose.Schema.Types;

// The fields Team 2 reads from Team 4's swap requests
const SwapRequest = mongoose.models.SwapRequest ?? mongoose.model('SwapRequest', new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    status: { type: String, default: 'Open' },
    completedBy: { type: ObjectId, ref: 'User' },
    completedAt: Date,
    withdrawnAt: Date,
  },
  { timestamps: true }
));

const at = (iso) => new Date(iso);

// Written straight to the collection, so the test also works with Team 4's real model (which has
// more required fields) once the swaps module is merged; the workflow status only reads these fields
const insert = (doc) => {
  const now = new Date();
  return SwapRequest.collection.insertOne({ createdAt: now, updatedAt: now, ...doc });
};

describe('pickSwapRequest', () => {
  const completed = { status: 'Completed', completedAt: at('2026-11-10T10:00:00Z'), updatedAt: at('2026-11-10T10:00:00Z') };

  it('uses the student\'s own request when they completed no swap, and the completed swap when they have no request', () => {
    const own = { status: 'Open', createdAt: at('2026-11-01T00:00:00Z') };
    assert.equal(pickSwapRequest(own, undefined), own);
    assert.equal(pickSwapRequest(undefined, completed), completed);
    assert.equal(pickSwapRequest(undefined, undefined), null);
  });

  it('prefers the completed swap over the own request it closed (closed a moment later)', () => {
    const own = {
      status: 'Withdrawn', createdAt: at('2026-11-01T00:00:00Z'), updatedAt: at('2026-11-10T10:00:00.050Z'),
    };
    assert.equal(pickSwapRequest(own, completed), completed);
  });

  it('prefers a request the student created after the swap', () => {
    const newer = { status: 'Open', createdAt: at('2026-11-12T09:00:00Z'), updatedAt: at('2026-11-12T09:00:00Z') };
    assert.equal(pickSwapRequest(newer, completed), newer);
  });
});

describe('req 37: both students in a completed swap show Swap Completed', () => {
  const users = {};
  const statusOf = async (student) => {
    const context = (await loadWorkflowContext([student._id])).get(String(student._id));
    return calculateWorkflowStatus(student, context).status;
  };

  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
    users.a = await createUser('student', { studentId: '58-4001' });
    users.b = await createUser('student', { studentId: '58-4002' });
    users.c = await createUser('student', { studentId: '58-4003' });
    users.d = await createUser('student', { studentId: '58-4004' });

    // B had an open request of their own, closed automatically when B completed A's request
    const { insertedId: bOwnId } = await insert({ student: users.b._id, status: 'Open' });
    const now = new Date();
    await insert({ student: users.a._id, status: 'Completed', completedBy: users.b._id, completedAt: now });
    await SwapRequest.collection.updateOne({ _id: bOwnId }, { $set: { status: 'Withdrawn', withdrawnAt: now, updatedAt: new Date(now.getTime() + 50) } });

    // C completed D's request and had no request of their own
    await insert({ student: users.d._id, status: 'Completed', completedBy: users.c._id, completedAt: new Date() });
  }, VERY_SLOW);

  after(async () => {
    const result = await dropTestDb();
    if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
  }, VERY_SLOW);

  it('the requester shows Swap Completed', SLOW, async () => {
    assert.equal(await statusOf(users.a), 'Swap Completed');
    assert.equal(await statusOf(users.d), 'Swap Completed');
  });

  it('the student who completed it shows Swap Completed, not Swap Withdrawn', SLOW, async () => {
    assert.equal(await statusOf(users.b), 'Swap Completed');
  });

  it('the student who completed it without a request of their own shows Swap Completed, not Not Assigned', SLOW, async () => {
    assert.equal(await statusOf(users.c), 'Swap Completed');
  });

  it('a new request created after the swap shows again', SLOW, async () => {
    await insert({ student: users.b._id, status: 'Open' });
    assert.equal(await statusOf(users.b), 'Swap Request Open');
  });
});
