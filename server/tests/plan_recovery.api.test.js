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
import { runDriftCheck } from '../src/modules/plan_recovery/plan_recovery.service.js';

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
const whatIf = (courseCodes, who) => as(api().post(`${BASE}/mine/what-if`).send({ courseCodes }), who);
const undo = (who) => as(api().delete(`${BASE}/mine`), who);
const list = (who) => as(api().get(`${BASE}/students`), who);
const acknowledge = (studentId, who) => as(api().post(`${BASE}/students/${studentId}/acknowledge`), who);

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

describe('Living plan: drift check (scheduled job)', () => {
  const OFF_TRACK = 'Your graduation plan is off track';
  const ADVISOR_ALERT = 'A student is off their graduation plan';
  const count = (user, title) => Notification.countDocuments({ user, title });

  it('tells the student and their Advisor once about each off-plan course', SLOW, async () => {
    const { omar, advisor } = world.users;
    const before = await GraduationPlan.findById(acceptedPlan._id).lean();

    const first = await runDriftCheck();
    assert.deepEqual(first.failed, []);
    assert.deepEqual(first.notified.map((n) => n.studentId), ['58-1001']);
    assert.deepEqual([...first.notified[0].courses].sort(), ['CSEN 102:failed', 'NETW 501:failed']);

    const toStudent = await Notification.findOne({ user: omar._id, title: OFF_TRACK }).lean();
    assert.match(toStudent.message, /NETW 501 failed \(FF\)/);
    assert.match(toStudent.message, /CSEN 102 failed \(FA\)/);
    const toAdvisor = await Notification.findOne({ user: advisor._id, title: ADVISOR_ALERT }).lean();
    assert.match(toAdvisor.message, /Omar Hassan \(58-1001\)/);
    assert.match(toAdvisor.message, /have not chosen a recovery path yet/);

    // Nothing new: the next run sends nothing
    const again = await runDriftCheck();
    assert.deepEqual(again.notified, []);
    assert.equal(await count(omar._id, OFF_TRACK), 1);
    assert.equal(await count(advisor._id, ADVISOR_ALERT), 1);

    // Only the record of what was reported is saved; the accepted plan is unchanged
    const record = await PlanRecovery.findOne({ student: omar._id }).lean();
    assert.deepEqual([...record.notifiedIssues].sort(), ['CSEN 102:failed', 'NETW 501:failed']);
    assert.deepEqual(record.choices, []);
    assert.deepEqual((await GraduationPlan.findById(acceptedPlan._id).lean()).terms, before.terms);
    assert.equal((await mine('omar')).body.recovery.savedAt, null); // no path chosen by the job
  });

  it('a course not reported before is the only news', SLOW, async () => {
    const { omar } = world.users;
    await PlanRecovery.updateOne({ student: omar._id }, { notifiedIssues: ['NETW 501:failed'] });
    const run = await runDriftCheck();
    assert.deepEqual(run.notified, [{ studentId: '58-1001', courses: ['CSEN 102:failed'] }]);
    const latest = await Notification.find({ user: omar._id, title: OFF_TRACK }).sort({ _id: -1 }).lean();
    assert.equal(latest.length, 2);
    assert.match(latest[0].message, /^CSEN 102 failed \(FA\)\./);
    assert.doesNotMatch(latest[0].message, /NETW 501/);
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
    assert.match(note.message, /Omar Hassan \(58-1001\) chose how/);
    assert.ok(note.message.includes(`NETW 501 → ${other.name} (recommended: `), note.message);
    assert.match(note.message, /1 of 2 picks differ from the recommendation/);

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

describe('Living plan: the Advisor hears about a change', () => {
  const CHOSE = 'A student chose a recovery path';
  const CHANGED = 'A student changed their recovery path';
  const advisorNotes = (title) => Notification.countDocuments({ user: world.users.advisor._id, title });

  it('saving the same picks again tells nobody; new picks are a change', SLOW, async () => {
    const saved = await PlanRecovery.findOne({ student: world.users.omar._id }).lean();
    const same = saved.choices.map(({ courseCode, academicYear, season }) => ({ courseCode, academicYear, season }));
    assert.equal((await save(same, 'omar')).status, 200);
    assert.equal(await advisorNotes(CHOSE), 1);
    assert.equal(await advisorNotes(CHANGED), 0);

    // Back to the recommended option for every course
    assert.equal((await save([], 'omar')).status, 200);
    assert.equal(await advisorNotes(CHANGED), 1);
    const note = await Notification.findOne({ user: world.users.advisor._id, title: CHANGED }).lean();
    assert.match(note.message, /Omar Hassan \(58-1001\) changed how/);
    assert.match(note.message, /Every pick follows the recommendation/);
  });
});

describe('Living plan: what if I fail a course this term', () => {
  it('only running-term courses of the plan can be tried', SLOW, async () => {
    assertError(await whatIf(['NETW 501'], 'omar'), 400);
    assertError(await whatIf([], 'omar'), 400);
    assertError(await whatIf(['DMET 501'], 'advisor'), 403);
  });

  it('shows the path as if the course failed, and saves nothing', SLOW, async () => {
    // For this test the plan has DMET 501 in the running Winter term
    const terms = acceptedPlan.toObject().terms.map((t) => (t.season === 'Spring' && t.academicYear === '2026/2027'
      ? { ...t, academicYear: '2026/2027', season: 'Winter' }
      : t));
    await GraduationPlan.updateOne({ _id: acceptedPlan._id }, { terms });
    try {
      const saved = await PlanRecovery.findOne({ student: world.users.omar._id }).lean();
      const res = await whatIf(['DMET 501'], 'omar');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.recovery.whatIf, ['DMET 501']);
      const issue = issueOf(res.body.recovery, 'DMET 501');
      assert.equal(issue.reason, 'failed');
      assert.equal(issue.whatIf, true);
      assert.equal(res.body.recovery.canChoose, false);
      assert.deepEqual(await PlanRecovery.findOne({ student: world.users.omar._id }).lean(), saved);
    } finally {
      await GraduationPlan.updateOne({ _id: acceptedPlan._id }, { terms: acceptedPlan.terms });
    }
  });
});

describe("Living plan: the Advisor's list and acknowledging a path", () => {
  it('the assigned Advisor sees the student with a path to review; others see nothing', SLOW, async () => {
    const res = await list('advisor');
    assert.equal(res.status, 200);
    const row = res.body.students.find((s) => s.studentId === '58-1001');
    assert.equal(row.status, 'offTrack');
    assert.equal(row.needsReview, true);
    assert.deepEqual(row.issues.map((i) => i.courseCode).sort(), ['CSEN 102', 'NETW 501']);
    assert.equal((await list('otherAdvisor')).body.students.length, 0);
    assert.equal((await list('coordinator')).body.students.length, 1);
    assertError(await list('omar'), 403);
  });

  it('only the assigned Advisor acknowledges; the student is told and the row is done', SLOW, async () => {
    assertError(await acknowledge('58-1001', 'otherAdvisor'), 404);
    assertError(await acknowledge('58-1001', 'coordinator'), 403);
    const res = await acknowledge('58-1001', 'advisor');
    assert.equal(res.status, 200);
    assert.ok(res.body.recovery.acknowledgedAt);
    assert.equal(res.body.recovery.canAcknowledge, false);
    assert.ok(await Notification.findOne({ user: world.users.omar._id, title: 'Your Advisor saw your recovery path' }));
    const row = (await list('advisor')).body.students.find((s) => s.studentId === '58-1001');
    assert.equal(row.needsReview, false);
    assert.ok((await mine('omar')).body.recovery.acknowledgedAt);
  });

  it('the student can undo their path; the Advisor is told and nothing is left to acknowledge', SLOW, async () => {
    const res = await undo('omar');
    assert.equal(res.status, 200);
    assert.equal(res.body.recovery.savedAt, null);
    assert.equal(res.body.recovery.acknowledgedAt, null);
    assert.ok(await Notification.findOne({ user: world.users.advisor._id, title: 'A student undid their recovery path' }));
    assertError(await undo('omar'), 409);
    assertError(await acknowledge('58-1001', 'advisor'), 409);
  });
});
