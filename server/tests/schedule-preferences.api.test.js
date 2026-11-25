// API tests for Team 5's scheduling preferences, run against Timeplex_test with Teams 3 and 4's real
// models: 57 (an advising student submits or updates their preferences for the current term, before
// Team 3's advising deadline, preferring only Team 4's real groups) and 58 (an Advisor or Coordinator views them).
// Expected bodies are written out from the requirements, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import SchedulePreference from '../src/modules/schedule-preferences/schedule-preferences.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const PREFERENCES = '/api/schedule-preferences';
const NO_PREFERENCES = 'No preferences submitted for this term; a schedule can still be created.';
const HODA = { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' };

let world;

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const mine = (termId, who) => as(api().get(`${PREFERENCES}/${termId}`), who);
const submit = (termId, body, who) => as(api().put(`${PREFERENCES}/${termId}`), who).send(body);
const ofStudent = (studentId, termId, who) =>
  as(api().get(`${PREFERENCES}/students/${studentId}/terms/${termId}`), who);

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('Req 57: an advising student submits or updates their scheduling preferences', () => {
  it('saves the first submission as version 1, in an open term', SLOW, async () => {
    const res = await submit(
      String(world.term._id),
      {
        preferredDays: [{ day: 'Sunday', priority: 1 }],
        avoidedTimes: [{ fromSlot: 4, toSlot: 5, day: 'Thursday', priority: 1 }],
        preferredGroups: [{ group: 3, priority: 1 }],
        note: 'Mornings please',
      },
      'omar'
    );
    assertOk(res);
    assert.equal(res.body.term.academicYear, '2026/2027');
    assert.equal(res.body.term.season, 'Winter');
    assert.equal(res.body.term.isCurrent, true);
    assert.equal(res.body.term.isOpen, true);
    assert.equal(res.body.preferences.version, 1);
    assert.deepEqual(res.body.preferences.preferredDays.map(({ day, priority }) => ({ day, priority })), [
      { day: 'Sunday', priority: 1 },
    ]);
    assert.equal(res.body.preferences.preferredGroups[0].group, 3);
    assert.equal(res.body.preferences.avoidedTimes[0].label, 'Avoid slots 4-5 on Thursday');
    assert.equal(res.body.preferences.note, 'Mornings please');
    assert.match(res.body.disclaimer, /not guaranteed/);
  });

  it('replaces every section on an update and raises the version', SLOW, async () => {
    const res = await submit(String(world.term._id), { daysOff: [{ day: 'Saturday', priority: 1 }] }, 'omar');
    assertOk(res);
    assert.equal(res.body.preferences.version, 2);
    assert.deepEqual(res.body.preferences.preferredDays, []);
    assert.deepEqual(res.body.preferences.preferredGroups, []);
    assert.equal(res.body.preferences.daysOff[0].day, 'Saturday');
    assert.equal(res.body.preferences.note, '');
  });

  it('shows the student their own saved preferences', SLOW, async () => {
    const res = await mine(String(world.term._id), 'omar');
    assertOk(res);
    assert.equal(res.body.preferences.version, 2);
    assert.equal(res.body.preferences.daysOff[0].day, 'Saturday');
  });

  it("refuses a submission once Team 3's advising deadline has passed", SLOW, async () => {
    const res = await submit(String(world.closedTerm._id), { preferredDays: [{ day: 'Monday', priority: 1 }] }, 'omar');
    assertError(res, 403, /advising deadline .* has passed/);
    assert.equal(await SchedulePreference.countDocuments({ term: world.closedTerm._id }), 0, 'it was saved anyway');
  });

  it('refuses a term that is not the current one, even before its advising deadline', SLOW, async () => {
    const day = 24 * 60 * 60 * 1000;
    const daysFromNow = (days) => new Date(Date.now() + days * day);
    const upcoming = await AcademicTerm.create({
      academicYear: '2026/2027',
      season: 'Summer Round 1',
      startDate: daysFromNow(160),
      endDate: daysFromNow(200),
      teachingStartDate: daysFromNow(162),
      teachingEndDate: daysFromNow(195),
      registrationStartDate: daysFromNow(152),
      registrationEndDate: daysFromNow(159),
      advisingDeadline: daysFromNow(158),
      swapDeadline: daysFromNow(170),
    });
    const res = await submit(String(upcoming._id), { daysOff: [{ day: 'Monday', priority: 1 }] }, 'omar');
    assertError(res, 403, /only be submitted for the current term/);
    assert.equal(await SchedulePreference.countDocuments({ term: upcoming._id }), 0, 'it was saved anyway');

    const view = await mine(String(upcoming._id), 'omar');
    assertOk(view);
    assert.equal(view.body.term.isCurrent, false);
    assert.equal(view.body.term.isOpen, false);
    await AcademicTerm.deleteOne({ _id: upcoming._id });
  });

  it('marks a closed term as not open when the student views it', SLOW, async () => {
    const res = await mine(String(world.closedTerm._id), 'omar');
    assertOk(res);
    assert.equal(res.body.term.isOpen, false);
    assert.equal(res.body.preferences, null);
  });

  it("accepts only a published group of the student's major and semester in that term", SLOW, async () => {
    // Team 4's templates: CSEN semester 5 has group 3 published and group 4 still a draft
    assertError(
      await submit(String(world.term._id), { preferredGroups: [{ group: 9, priority: 1 }] }, 'omar'),
      400,
      /Group 9 is not a group of CSEN semester 5 in Winter 2026\/2027/
    );
    assertError(await submit(String(world.term._id), { preferredGroups: [{ group: 4, priority: 1 }] }, 'omar'), 400, /Group 4/);
    // Nour is DMET semester 4, which has no groups at all
    assertError(await submit(String(world.term._id), { preferredGroups: [{ group: 3, priority: 1 }] }, 'nour'), 400, /Group 3/);
  });

  it('lists the published groups the student may prefer', SLOW, async () => {
    const res = await mine(String(world.term._id), 'omar');
    assertOk(res);
    // Group 4 is still a draft, so only group 3 is offered
    assert.deepEqual(res.body.availableGroups, [{ group: 3, lectureGroup: 1 }]);
    assert.deepEqual((await mine(String(world.term._id), 'nour')).body.availableGroups, []);
  });

  it('rejects conflicting or malformed preferences', SLOW, async () => {
    const bothDays = {
      preferredDays: [{ day: 'Sunday', priority: 1 }],
      avoidedDays: [{ day: 'Sunday', priority: 1 }],
    };
    assertError(await submit(String(world.term._id), bothDays, 'omar'), 400, /Sunday is both a preferred day and an avoided day/);
    const sameTime = {
      preferredTimes: [{ fromSlot: 1, toSlot: 2, priority: 1 }],
      avoidedTimes: [{ fromSlot: 2, toSlot: 5, priority: 1 }],
    };
    assertError(await submit(String(world.term._id), sameTime, 'omar'), 400, /period 2 is both preferred and avoided/);
    assertError(await submit(String(world.term._id), { preferredDays: [{ day: 'Friday', priority: 1 }] }, 'omar'), 400);
    assertError(
      await submit(String(world.term._id), { preferredTimes: [{ fromSlot: 4, toSlot: 2, priority: 1 }] }, 'omar'),
      400
    );
  });

  it('answers 404 for an unknown term and 400 for a malformed term id', SLOW, async () => {
    const unknown = new mongoose.Types.ObjectId().toString();
    assertError(await submit(unknown, { note: 'x' }, 'omar'), 404, 'Academic term not found');
    assertError(await submit('abc', { note: 'x' }, 'omar'), 400);
  });

  it('is for advising students only', SLOW, async () => {
    assertError(await submit(String(world.term._id), { note: 'x' }, 'laila'), 403);
    assertError(await submit(String(world.term._id), { note: 'x' }, 'advisor'), 403);
    assertError(await submit(String(world.term._id), { note: 'x' }), 401);
  });
});

describe("Req 58: an Advisor or Coordinator views a student's scheduling preferences", () => {
  it('shows the saved preferences to any Advisor, with the student summary', SLOW, async () => {
    // otherAdvisor is not Omar's advisor: any Advisor may view them
    const res = await ofStudent('58-1001', String(world.term._id), 'otherAdvisor');
    assertOk(res);
    assert.equal(res.body.student.studentId, '58-1001');
    assert.deepEqual(res.body.student.assignedAdvisor, HODA);
    assert.equal(res.body.term.season, 'Winter');
    assert.equal(res.body.preferences.daysOff[0].day, 'Saturday');
    assert.equal(res.body.message, null);
    assert.match(res.body.disclaimer, /not guaranteed/);
  });

  it('shows a Coordinator the same preferences', SLOW, async () => {
    const res = await ofStudent('58-1001', String(world.term._id), 'coordinator');
    assertOk(res);
    assert.equal(res.body.preferences.version, 2);
  });

  it('says so when the student submitted nothing for the term', SLOW, async () => {
    const res = await ofStudent('58-1002', String(world.term._id), 'advisor');
    assertOk(res);
    assert.equal(res.body.preferences, null);
    assert.equal(res.body.message, NO_PREFERENCES);
  });

  it('refuses students and normal-student records', SLOW, async () => {
    assertError(await ofStudent('58-1001', String(world.term._id), 'omar'), 403);
    assertError(await ofStudent('61-1004', String(world.term._id), 'advisor'), 403);
  });

  it('treats a deactivated advising student as not found', SLOW, async () => {
    assertError(await ofStudent('58-1003', String(world.term._id), 'advisor'), 404, 'Student 58-1003 not found');
    assertError(await ofStudent('58-1003', String(world.term._id), 'coordinator'), 404);
  });

  it('answers 400 for a malformed term and 404 for an unknown one', SLOW, async () => {
    assertError(await ofStudent('58-1001', 'abc', 'advisor'), 400);
    assertError(await ofStudent('58-1001', new mongoose.Types.ObjectId().toString(), 'advisor'), 404);
  });
});
