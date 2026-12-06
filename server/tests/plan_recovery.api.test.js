// API tests for the Living plan (plan recovery), run against Timeplex_test with the shared Team 5
// world. The accepted graduation plan is only read, never changed.
//   Omar 58-1001: CSEN semester 5 during Winter 2026/2027, probation, assigned to Hoda (advisor).
//     Failed CSEN 102 (FA) and NETW 501 (FF, in Winter 2024/2025).
//   His accepted plan here: Winter 2024/2025 NETW 501 (ended: he failed it), Spring 2026/2027
//     DMET 501 and CSEN 201 (CSEN 201 needs CSEN 102, which he failed outside the plan).
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import Course from '../src/modules/courses/courses.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import PlanRecovery from '../src/modules/plan_recovery/plan_recovery.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const BASE = '/api/plan-recovery';

let world;
let acceptedPlan;

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const mine = (who) => as(api().get(`${BASE}/mine`), who);
const preview = (choices, who) => as(api().post(`${BASE}/mine/preview`).send({ choices }), who);
const save = (choices, who) => as(api().put(`${BASE}/mine`).send({ choices }), who);
const forStudent = (studentId, who) => as(api().get(`${BASE}/students/${studentId}`), who);

const planned = (course) => ({
  courseCode: course.code,
  courseName: course.name,
  creditHours: course.creditHours,
  courseType: course.courseType,
});
const issueOf = (recovery, code) => recovery.issues.find((i) => i.courseCode === code);

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  await Course.updateOne({ code: 'CSEN 201' }, { prerequisites: [world.courses['CSEN 102']._id] });
  const { courses, users } = world;
  acceptedPlan = await GraduationPlan.create({
    student: users.omar._id,
    studentId: '58-1001',
    createdBy: users.advisor._id,
    status: 'Accepted',
    submittedAt: new Date('2024-09-01'),
    submittedBy: users.advisor._id,
    decision: { decidedBy: users.coordinator._id, decidedAt: new Date('2024-09-02'), responseNote: 'Accepted' },
    terms: [
      { academicYear: '2024/2025', season: 'Winter', courses: [planned(courses['NETW 501'])] },
      { academicYear: '2026/2027', season: 'Spring', courses: [planned(courses['DMET 501']), planned(courses['CSEN 201'])] },
    ],
  });
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('Living plan: access', () => {
  it('needs a login', SLOW, async () => {
    assertError(await mine(), 401);
  });

  it('a student without an accepted plan gets null', SLOW, async () => {
    const res = await mine('nour');
    assert.equal(res.status, 200);
    assert.equal(res.body.recovery, null);
  });

  it('staff other than the student\'s Advisor (or a Coordinator) get 404', SLOW, async () => {
    assertError(await forStudent('58-1001', 'otherAdvisor'), 404);
    assertError(await forStudent('58-1001', 'omar'), 403);
  });
});

describe('Living plan: what went off-plan and the options', () => {
  it('flags the failed planned course and the failed course outside the plan', SLOW, async () => {
    const res = await mine('omar');
    assert.equal(res.status, 200);
    const { recovery } = res.body;
    assert.equal(recovery.status, 'offTrack');
    assert.equal(recovery.canChoose, true);
    assert.equal(recovery.savedAt, null);

    const netw = issueOf(recovery, 'NETW 501');
    assert.equal(netw.reason, 'failed');
    assert.equal(netw.grade, 'FF');
    assert.equal(netw.plannedTerm.season, 'Winter');
    const csen = issueOf(recovery, 'CSEN 102');
    assert.equal(csen.reason, 'failed');
    assert.equal(csen.plannedTerm, null);

    for (const issue of recovery.issues) {
      assert.ok(issue.options.length > 0, `${issue.courseCode} has options`);
      assert.equal(issue.options.filter((o) => o.recommended).length, 1);
      assert.equal(issue.chosen, false);
      assert.ok(issue.selected.recommended);
    }
    // The ended term keeps what happened; the plan's later course that needs CSEN 102 moves after it
    const ended = recovery.original.terms.find((t) => t.name === 'Winter 2024/2025');
    assert.deepEqual(ended.courses.map((c) => [c.courseCode, c.outcome]), [['NETW 501', 'failed']]);
    const all = recovery.projected.terms.flatMap((t) => t.courses.map((c) => ({ ...c, term: t.name })));
    const csen102 = all.find((c) => c.courseCode === 'CSEN 102');
    const csen201 = all.find((c) => c.courseCode === 'CSEN 201');
    assert.equal(csen102.change, 'retake');
    assert.equal(csen201.change, 'pushed');
    assert.equal(csen201.because, 'CSEN 102');
  });

  it('previews another option without saving it', SLOW, async () => {
    const { recovery } = (await mine('omar')).body;
    const other = issueOf(recovery, 'NETW 501').options.find((o) => !o.recommended);
    const res = await preview([{ courseCode: 'NETW 501', academicYear: other.academicYear, season: other.season }], 'omar');
    assert.equal(res.status, 200);
    const picked = issueOf(res.body.recovery, 'NETW 501');
    assert.equal(picked.chosen, true);
    assert.equal(picked.selected.name, other.name);
    assert.equal(await PlanRecovery.countDocuments(), 0);
  });

  it('a preview drops an option that is not offered; saving one is refused', SLOW, async () => {
    const res = await preview([{ courseCode: 'NETW 501', academicYear: '2020/2021', season: 'Winter' }], 'omar');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.recovery.droppedChoices, ['NETW 501']);
    assert.ok(issueOf(res.body.recovery, 'NETW 501').selected.recommended);
    assertError(await save([{ courseCode: 'NETW 501', academicYear: '2020/2021', season: 'Winter' }], 'omar'), 400);
    assertError(await save([{ courseCode: 'NETW 501', season: 'Autumn' }], 'omar'), 400);
  });
});

describe('Living plan: the student continues with a path', () => {
  it('saves the path, tells the Advisor, and leaves the accepted plan unchanged', SLOW, async () => {
    const before = await GraduationPlan.findById(acceptedPlan._id).lean();
    const { recovery } = (await mine('omar')).body;
    const other = issueOf(recovery, 'NETW 501').options.find((o) => !o.recommended);
    const res = await save([{ courseCode: 'NETW 501', academicYear: other.academicYear, season: other.season }], 'omar');
    assert.equal(res.status, 200);
    assert.ok(res.body.recovery.savedAt);

    // Every affected course is stored: the picked one and the recommended one for the rest
    const stored = await PlanRecovery.findOne({ student: world.users.omar._id }).lean();
    assert.deepEqual(stored.choices.map((c) => c.courseCode).sort(), ['CSEN 102', 'NETW 501']);

    const after = await GraduationPlan.findById(acceptedPlan._id).lean();
    assert.deepEqual(after.terms, before.terms);
    assert.equal(after.status, 'Accepted');

    const note = await Notification.findOne({ user: world.users.advisor._id, title: 'A student chose a recovery path' }).lean();
    assert.ok(note);
    assert.match(note.message, /Omar Hassan \(58-1001\)/);

    const reread = (await mine('omar')).body.recovery;
    assert.equal(issueOf(reread, 'NETW 501').chosen, true);
    assert.equal(issueOf(reread, 'NETW 501').selected.name, other.name);
  });

  it('the Advisor and a Coordinator see the chosen path read-only', SLOW, async () => {
    for (const who of ['advisor', 'coordinator']) {
      const res = await forStudent('58-1001', who);
      assert.equal(res.status, 200, who);
      assert.equal(res.body.recovery.canChoose, false);
      assert.equal(issueOf(res.body.recovery, 'NETW 501').chosen, true);
    }
  });
});
