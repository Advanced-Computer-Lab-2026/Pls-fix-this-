// Tests for getApprovedExtraHours and getActiveExtraHours, the functions other teams import
// (e.g. schedule validation, req 79: credit-hour limit = allowance + approved extra hours).
// Run against Timeplex_test; requests are inserted directly with the statuses each case needs.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import { getApprovedExtraHours, getActiveExtraHours } from '../src/modules/extra-hours/extra-hours.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const newId = () => new mongoose.Types.ObjectId();

const student = newId();
const otherStudent = newId();
const term = newId();
const otherTerm = newId();

// One request of `hours` (split into 1-hour courses) with the given decision / settlement status
const make = (hours, fields = {}) =>
  ExtraHoursRequest.create({
    student,
    term,
    requestedBy: newId(),
    courses: Array.from({ length: hours }, (_, i) => ({ course: newId(), courseCode: `C ${i}`, creditHours: 1, isRepeated: false })),
    eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 30, graduatingWithinYear: true },
    ...fields,
  });
const approved = (settlementStatus) => ({ decision: 'Approved', settlementStatus });

before(async () => {
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  await make(2, approved('paid'));
  await make(3, approved('paid'));
  await make(1, approved('awaiting_payment_choice'));
  await make(4, approved('deferred'));
  // Not counted: refunded or cancelled settlements, and requests that are not approved
  await make(5, approved('refunded'));
  await make(6, approved('deferred_cancelled'));
  await make(7, { decision: 'Pending' });
  await make(8, { decision: 'Rejected' });
  await make(9, { decision: 'Withdrawn' });
  // Not counted: another term, another student
  await make(10, { ...approved('paid'), term: otherTerm });
  await make(11, { ...approved('paid'), student: otherStudent });
}, VERY_SLOW);

after(async () => {
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('getApprovedExtraHours(studentId, termId)', () => {
  it('adds up the approved hours of that student in that term, paid or not yet', SLOW, async () => {
    assert.equal(await getApprovedExtraHours(student, term), 2 + 3 + 1 + 4);
  });

  it('accepts the ids as strings', SLOW, async () => {
    assert.equal(await getApprovedExtraHours(String(student), String(term)), 10);
  });

  it('is 0 when there is nothing approved', SLOW, async () => {
    assert.equal(await getApprovedExtraHours(student, newId()), 0);
    assert.equal(await getApprovedExtraHours(newId(), term), 0);
  });
});

describe('getActiveExtraHours(studentId, termId)', () => {
  it('adds up the approved hours that are paid or added to the next installment (req 92)', SLOW, async () => {
    // paid 2 + 3, deferred 4; not "awaiting payment choice" (1), refunded (5) or deferred_cancelled (6)
    assert.equal(await getActiveExtraHours(student, term), 2 + 3 + 4);
    assert.equal(await getActiveExtraHours(otherStudent, term), 11);
    assert.equal(await getActiveExtraHours(student, otherTerm), 10);
  });

  it('is 0 when nothing is activated', SLOW, async () => {
    assert.equal(await getActiveExtraHours(student, newId()), 0);
  });
});
