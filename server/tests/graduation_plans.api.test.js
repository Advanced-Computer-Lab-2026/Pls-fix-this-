// API tests for graduation plans (reqs 103-107), run against Timeplex_test with the shared Team 5
// world. Expected values are written out from the requirements.
//   Omar 58-1001: CSEN semester 5, probation, assigned to Hoda (advisor). Passed MATH 101, PHYS 101;
//     failed CSEN 102 (FA) and NETW 501 (FF).
//   Remaining (CSEN): CSEN 102, CSEN 201 (needs CSEN 102), DMET 501, NETW 501, GERM 101 (huma,
//     Summer only), and the electives CSEN 301 + ELEC 901-904 (added below so a plan can reach 4).
//   Nour 58-1002: DMET semester 4, good standing, assigned below to otherAdvisor.
//   Running term: Winter 2026/2027. Omar's plan runs until semester 10, a Summer after each Spring:
//     Spring 26/27 (6), Summer 26/27, Winter 27/28 (7), Spring 27/28 (8), Summer 27/28,
//     Winter 28/29 (9), Spring 28/29 (10), Summer 28/29.
//   Limits (req 59, probation = ceil(standard x 0.75)): semester 6 -> 23, 7 -> 21, 8-10 -> 18;
//     each Summer has the limit of the Spring before it.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import Course from '../src/modules/courses/courses.model.js';
import User from '../src/modules/users/user.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const PLANS = '/api/graduation-plans';

let world;

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const post = (body, who) => as(api().post(PLANS).send(body), who);
const planning = (studentId, who, query = '') => as(api().get(`${PLANS}/students/${studentId}/planning${query}`), who);
const patch = (id, body, who) => as(api().patch(`${PLANS}/${id}`).send(body), who);
const submit = (id, who) => as(api().post(`${PLANS}/${id}/submit`), who);
const view = (id, who) => as(api().get(`${PLANS}/${id}`), who);
const remove = (id, who) => as(api().delete(`${PLANS}/${id}`), who);
const planOf = async (studentId) => String((await GraduationPlan.findOne({ studentId }))._id);

// A placement: { courseCode, academicYear, season }
const a = (courseCode, season, academicYear) => ({ courseCode, academicYear, season });
const omar = (assignments, extra = {}) => ({ studentId: '58-1001', assignments, ...extra });

const OMAR_TERMS = [
  ['Spring 2026/2027', 6],
  ['Summer Round 1 2026/2027', 6],
  ['Summer Round 2 2026/2027', 6],
  ['Winter 2027/2028', 7],
  ['Spring 2027/2028', 8],
  ['Summer Round 1 2027/2028', 8],
  ['Summer Round 2 2027/2028', 8],
  ['Winter 2028/2029', 9],
  ['Spring 2028/2029', 10],
  ['Summer Round 1 2028/2029', 10],
  ['Summer Round 2 2028/2029', 10],
];
const OMAR_LIMITS = [
  ['Spring 2026/2027', 6, 23],
  ['Summer 2026/2027', 6, 23],
  ['Winter 2027/2028', 7, 21],
  ['Spring 2027/2028', 8, 18],
  ['Summer 2027/2028', 8, 18],
  ['Winter 2028/2029', 9, 18],
  ['Spring 2028/2029', 10, 18],
  ['Summer 2028/2029', 10, 18],
];

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  // CSEN 201 needs CSEN 102; GERM 101 is only offered in Summer
  await Course.updateOne({ code: 'CSEN 201' }, { prerequisites: [world.courses['CSEN 102']._id] });
  await Course.updateOne({ code: 'GERM 101' }, { offeringSeasons: ['Summer'] });
  // Enough electives (4, for both majors) for a plan to reach the minimum of 4
  for (const code of ['ELEC 901', 'ELEC 902', 'ELEC 903', 'ELEC 904']) {
    await Course.create({
      code,
      name: `Elective ${code}`,
      lectureHours: 2,
      tutorialHours: 2,
      creditHours: 4,
      courseType: 'elective',
      faculty: 'MET',
      recommendedFor: [{ major: 'CSEN' }, { major: 'DMET' }],
      offeringSeasons: ['Winter', 'Spring'],
    });
  }
  // Nour has no Advisor in the shared world: otherAdvisor is hers here
  await User.updateOne({ _id: world.users.nour._id }, { advisorId: world.users.otherAdvisor._id });
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

// --- Req 103 ---------------------------------------------------------------------------

describe('Req 103: access', () => {
  it('needs a login', SLOW, async () => {
    assertError(await post(omar([])), 401);
  });

  it('is for Advisors only', SLOW, async () => {
    for (const who of ['coordinator', 'administrator', 'omar']) {
      assertError(await post(omar([]), who), 403);
    }
  });

  it("only the student's assigned Advisor can create their plan", SLOW, async () => {
    assertError(await post(omar([]), 'otherAdvisor'), 403, "Only the student's assigned Advisor can work on their graduation plan");
  });

  it('only works for an active advising student', SLOW, async () => {
    assertError(await post({ studentId: '61-1004', assignments: [] }, 'advisor'), 404); // normal
    assertError(await post({ studentId: '58-1003', assignments: [] }, 'advisor'), 404); // deactivated
    assertError(await post({ studentId: '99-9999', assignments: [] }, 'advisor'), 404); // unknown
  });

  it('rejects a badly shaped body', SLOW, async () => {
    assertError(await post({ studentId: 'TEST001' }, 'advisor'), 400, /XX-XXXX/);
    assertError(await post(omar([a('CSEN 102', 'Autumn', '2026/2027')]), 'advisor'), 400);
    assertError(await post(omar([{ courseCode: 'CSEN 102', season: 'Spring' }]), 'advisor'), 400, /academicYear/);
    assertError(await post(omar([a('CSEN 102', 'Spring', '2026-2027')]), 'advisor'), 400, /2026\/2027/);
    assertError(await post(omar([], { extraSemesters: -1 }), 'advisor'), 400, /extraSemesters/);
  });
});

describe('Req 103: planning options (before a plan exists)', () => {
  it('gives every term until semester 10, with limits, remaining courses and electives', SLOW, async () => {
    const res = await planning('58-1001', 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['planning']);
    const p = res.body.planning;
    assert.deepEqual(p.terms.map((t) => [t.name, t.semester]), OMAR_TERMS);
    assert.ok(p.terms.every((t) => t.afterGraduation === false));
    assert.deepEqual(p.hourLimits.map((l) => [l.name, l.semester, l.maxHours]), OMAR_LIMITS);
    assert.deepEqual(p.remainingCourses.map((c) => c.courseCode).sort(), [
      'CSEN 102',
      'CSEN 201',
      'CSEN 301',
      'DMET 501',
      'ELEC 901',
      'ELEC 902',
      'ELEC 903',
      'ELEC 904',
      'GERM 101',
      'NETW 501',
    ]);
    const csen201 = p.remainingCourses.find((c) => c.courseCode === 'CSEN 201');
    assert.deepEqual(csen201.prerequisites, [{ courseCode: 'CSEN 102', courseName: 'Introduction to Computer Science' }]);
    assert.deepEqual(p.electives, { required: 4, passed: 0 });
    assert.equal(p.graduationSemester, 10);
    assert.equal(p.extraSemesters, 0);
    assert.equal(p.assignedToYou, true);
    assert.deepEqual(p.assignedAdvisor, { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' });
    assert.equal(p.hasPlan, false);
    assert.equal(p.graduationPlan, null);
  });

  it('adds terms after semester 10 for added semesters', SLOW, async () => {
    const res = await planning('58-1001', 'advisor', '?extraSemesters=1');
    assert.equal(res.status, 200, res.text);
    const last = res.body.planning.terms.at(-1);
    assert.deepEqual([last.name, last.semester, last.afterGraduation], ['Winter 2029/2030', 11, true]);
    assert.equal(res.body.planning.extraSemesters, 1);
  });

  it("tells another Advisor who the student's Advisor is", SLOW, async () => {
    const res = await planning('58-1001', 'otherAdvisor');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.planning.assignedToYou, false);
    assert.equal(res.body.planning.assignedAdvisor.fullName, 'Hoda Samir');
  });

  it('is for Advisors only, for active advising students', SLOW, async () => {
    assertError(await planning('58-1001'), 401);
    assertError(await planning('58-1001', 'coordinator'), 403);
    assertError(await planning('61-1004', 'advisor'), 404);
    assertError(await planning('TEST001', 'advisor'), 400, /XX-XXXX/);
    assertError(await planning('58-1001', 'advisor', '?extraSemesters=abc'), 400);
  });
});

describe('Req 103: placement rules', () => {
  it('rejects a course outside its offering season', SLOW, async () => {
    const res = await post(omar([a('GERM 101', 'Spring', '2026/2027')]), 'advisor');
    assertError(res, 400, /GERM 101 isn't offered in Spring 2026\/2027/);
  });

  it('rejects a course placed before its prerequisite', SLOW, async () => {
    const res = await post(
      omar([a('CSEN 102', 'Winter', '2027/2028'), a('CSEN 201', 'Spring', '2026/2027')]),
      'advisor'
    );
    assertError(res, 400, /CSEN 201 \(Spring 2026\/2027\) needs CSEN 102 in an earlier term/);
  });

  it('rejects a term above its credit-hour limit (23 in Spring 26/27 on probation)', SLOW, async () => {
    // DMET 501 made 20 hours for this test: 4 + 20 = 24 > 23
    await Course.updateOne({ code: 'DMET 501' }, { creditHours: 20 });
    try {
      const res = await post(
        omar([a('CSEN 102', 'Spring', '2026/2027'), a('DMET 501', 'Spring', '2026/2027')]),
        'advisor'
      );
      assertError(res, 400, 'Spring 2026/2027 is over its limit: 24 of 23 credit hours');
    } finally {
      await Course.updateOne({ code: 'DMET 501' }, { creditHours: 4 });
    }
  });

  it("rejects passed courses and terms outside the plan", SLOW, async () => {
    assertError(await post(omar([a('MATH 101', 'Spring', '2026/2027')]), 'advisor'), 400, /MATH 101 is not a remaining course/);
    assertError(
      await post(omar([a('CSEN 102', 'Winter', '2029/2030')]), 'advisor'),
      400,
      "CSEN 102 is assigned to Winter 2029/2030, which is not one of the plan's terms"
    );
  });

  it('reports every problem at once and saves nothing', SLOW, async () => {
    const res = await post(omar([a('MATH 101', 'Spring', '2026/2027'), a('GERM 101', 'Winter', '2027/2028')]), 'advisor');
    assertError(res, 400);
    assert.match(res.body.message, /MATH 101/);
    assert.match(res.body.message, /GERM 101/);
    assert.equal(await GraduationPlan.countDocuments(), 0);
  });
});

describe('Req 103: creating a plan', () => {
  let created;

  it('creates a private draft covering every term until semester 10', SLOW, async () => {
    const res = await post(
      omar([
        a('CSEN 102', 'Spring', '2026/2027'),
        a('NETW 501', 'Spring', '2026/2027'),
        a('GERM 101', 'Summer Round 1', '2026/2027'),
        a('CSEN 201', 'Winter', '2027/2028'),
      ]),
      'advisor'
    );
    assert.equal(res.status, 201, res.text);
    assert.deepEqual(Object.keys(res.body), ['graduationPlan']);
    created = res.body.graduationPlan;

    assert.equal(created.status, 'Draft');
    assert.deepEqual(created.student, { studentId: '58-1001', fullName: 'Omar Hassan', major: 'CSEN' });
    assert.deepEqual(created.createdBy, {
      id: String(world.users.advisor._id),
      fullName: 'Hoda Samir',
      gucEmail: 'hoda.samir@guc.edu.eg',
    });
    assert.deepEqual(created.terms.map((t) => [t.name, t.semester]), OMAR_TERMS);
    assert.deepEqual(
      created.terms.slice(0, 4).map((t) => [t.creditHours, t.courses.map((c) => c.courseCode)]),
      [
        [8, ['CSEN 102', 'NETW 501']],
        [4, ['GERM 101']],
        [0, []],
        [4, ['CSEN 201']],
      ]
    );
    assert.deepEqual(
      created.hourLimits.slice(0, 3).map((l) => [l.name, l.maxHours, l.assignedHours]),
      [
        ['Spring 2026/2027', 23, 8],
        ['Summer 2026/2027', 23, 4],
        ['Winter 2027/2028', 21, 4],
      ]
    );
    assert.deepEqual(created.unassignedCourses.map((c) => c.courseCode), ['DMET 501']);
    assert.deepEqual(created.electives, { required: 4, passed: 0, assigned: 0, stillNeeded: 4 });
    assert.equal(created.extraSemesters, 0);
    assert.equal(created.graduatesOnTime, true);
    assert.equal(created.submittedAt, null);
  });

  it('saves who created it and the course details', SLOW, async () => {
    const stored = await GraduationPlan.findById(created.id).lean();
    assert.equal(String(stored.createdBy), String(world.users.advisor._id));
    assert.equal(stored.studentId, '58-1001');
    assert.equal(stored.extraSemesters, 0);
    assert.deepEqual(stored.terms[0].courses[0], {
      courseCode: 'CSEN 102',
      courseName: 'Introduction to Computer Science',
      creditHours: 4,
      courseType: 'core',
    });
  });

  it('allows only one plan per student', SLOW, async () => {
    assertError(await post(omar([]), 'advisor'), 409, /already has a graduation plan/);
  });

  it("lets another student's Advisor create an empty draft", SLOW, async () => {
    const res = await post({ studentId: '58-1002' }, 'otherAdvisor');
    assert.equal(res.status, 201, res.text);
    assert.ok(res.body.graduationPlan.terms.every((t) => t.courses.length === 0));
    // Nour: DMET semester 4, good standing -> Spring 26/27 = semester 5 (30)
    assert.deepEqual(res.body.graduationPlan.hourLimits[0], {
      name: 'Spring 2026/2027',
      places: ['Spring 2026/2027'],
      semester: 5,
      standardAllowance: 30,
      approvedExtraHours: 0,
      maxHours: 30,
      bachelor: false,
      assignedHours: 0,
    });
  });

  it('shows the assigned Advisor their plan, and only that it exists to others', SLOW, async () => {
    const own = await planning('58-1001', 'advisor');
    assert.equal(own.body.planning.hasPlan, true);
    assert.equal(own.body.planning.graduationPlan.id, created.id);
    const other = await planning('58-1001', 'otherAdvisor');
    assert.equal(other.body.planning.hasPlan, true);
    assert.equal(other.body.planning.graduationPlan, null);
  });
});

// --- Req 104 ---------------------------------------------------------------------------

describe('Req 104: the assigned Advisor updates a draft plan', () => {
  let planId;
  before(async () => {
    planId = await planOf('58-1001');
  });

  it('replaces the assignments and keeps it a draft', SLOW, async () => {
    const before = await GraduationPlan.findById(planId).lean();
    const res = await patch(
      planId,
      {
        assignments: [
          a('CSEN 102', 'Spring', '2026/2027'),
          a('DMET 501', 'Spring', '2026/2027'),
          a('CSEN 301', 'Winter', '2027/2028'),
          a('CSEN 201', 'Winter', '2027/2028'),
        ],
      },
      'advisor'
    );
    assert.equal(res.status, 200, res.text);
    const plan = res.body.graduationPlan;
    assert.equal(plan.id, planId);
    assert.equal(plan.status, 'Draft');
    assert.deepEqual(plan.terms[0].courses.map((c) => c.courseCode), ['CSEN 102', 'DMET 501']);
    assert.deepEqual(plan.terms[3].courses.map((c) => c.courseCode), ['CSEN 301', 'CSEN 201']);
    assert.deepEqual(plan.unassignedCourses.map((c) => c.courseCode).sort(), ['GERM 101', 'NETW 501']);
    assert.deepEqual(plan.electives, { required: 4, passed: 0, assigned: 1, stillNeeded: 3 });
    const after = await GraduationPlan.findById(planId).lean();
    assert.ok(after.updatedAt > before.updatedAt);
  });

  it('adds a semester after semester 10: a course there means not graduating on time', SLOW, async () => {
    const res = await patch(
      planId,
      { assignments: [a('CSEN 102', 'Spring', '2026/2027'), a('DMET 501', 'Winter', '2029/2030')], extraSemesters: 1 },
      'advisor'
    );
    assert.equal(res.status, 200, res.text);
    const plan = res.body.graduationPlan;
    assert.equal(plan.extraSemesters, 1);
    assert.equal(plan.graduatesOnTime, false);
    const last = plan.terms.at(-1);
    assert.deepEqual([last.name, last.semester, last.afterGraduation], ['Winter 2029/2030', 11, true]);
    assert.deepEqual(last.courses.map((c) => c.courseCode), ['DMET 501']);
    // Semester 11 on probation: ceil(24 x 0.75) = 18
    assert.deepEqual(plan.hourLimits.at(-1), {
      name: 'Winter 2029/2030',
      places: ['Winter 2029/2030'],
      semester: 11,
      standardAllowance: 18,
      approvedExtraHours: 0,
      maxHours: 18,
      bachelor: false,
      assignedHours: 4,
    });
  });

  it('cannot remove an added semester that still has courses', SLOW, async () => {
    const res = await patch(
      planId,
      { assignments: [a('CSEN 102', 'Spring', '2026/2027'), a('DMET 501', 'Winter', '2029/2030')], extraSemesters: 0 },
      'advisor'
    );
    assertError(res, 400, "DMET 501 is assigned to Winter 2029/2030, which is not one of the plan's terms");
    assert.equal((await GraduationPlan.findById(planId)).extraSemesters, 1);
  });

  it('removes an empty added semester, and the plan is on time again', SLOW, async () => {
    const res = await patch(planId, { assignments: [a('CSEN 102', 'Spring', '2026/2027')], extraSemesters: 0 }, 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.graduationPlan.extraSemesters, 0);
    assert.equal(res.body.graduationPlan.graduatesOnTime, true);
    assert.equal(res.body.graduationPlan.terms.length, 11);
  });

  it('keeps the added semesters when the update leaves them out', SLOW, async () => {
    await patch(planId, { assignments: [], extraSemesters: 2 }, 'advisor');
    const res = await patch(planId, { assignments: [] }, 'advisor');
    assert.equal(res.body.graduationPlan.extraSemesters, 2);
    await patch(planId, { assignments: [], extraSemesters: 0 }, 'advisor');
  });

  it('runs the same checks as creating and leaves the plan unchanged on failure', SLOW, async () => {
    await patch(planId, { assignments: [a('CSEN 102', 'Spring', '2026/2027')] }, 'advisor');
    const res = await patch(
      planId,
      { assignments: [a('CSEN 201', 'Spring', '2026/2027'), a('GERM 101', 'Winter', '2027/2028')] },
      'advisor'
    );
    assertError(res, 400);
    assert.match(res.body.message, /CSEN 201 needs CSEN 102 first/);
    assert.match(res.body.message, /GERM 101 isn't offered in Winter 2027\/2028/);
    const stored = await GraduationPlan.findById(planId).lean();
    assert.deepEqual(stored.terms.flatMap((t) => t.courses.map((c) => c.courseCode)), ['CSEN 102']);
  });

  it("is only for the student's assigned Advisor", SLOW, async () => {
    assertError(await patch(planId, { assignments: [] }), 401);
    assertError(await patch(planId, { assignments: [] }, 'otherAdvisor'), 403, /assigned Advisor/);
    assertError(await patch(planId, { assignments: [] }, 'coordinator'), 403);
  });

  it('follows the student to a newly assigned Advisor', SLOW, async () => {
    await User.updateOne({ _id: world.users.omar._id }, { advisorId: world.users.otherAdvisor._id });
    try {
      const res = await patch(planId, { assignments: [a('CSEN 102', 'Spring', '2026/2027')] }, 'otherAdvisor');
      assert.equal(res.status, 200, res.text);
      assertError(await patch(planId, { assignments: [] }, 'advisor'), 403);
      assertError(await view(planId, 'advisor'), 404);
    } finally {
      await User.updateOne({ _id: world.users.omar._id }, { advisorId: world.users.advisor._id });
    }
  });

  it('needs a valid plan id and a list of assignments', SLOW, async () => {
    assertError(await patch('not-an-id', { assignments: [] }, 'advisor'), 400, /planId/);
    assertError(await patch('0123456789abcdef01234567', { assignments: [] }, 'advisor'), 404);
    assertError(await patch(planId, {}, 'advisor'), 400, /assignments/);
  });

  it('cannot update a submitted or accepted plan', SLOW, async () => {
    for (const status of ['Submitted', 'Accepted']) {
      await GraduationPlan.updateOne({ _id: planId }, { status });
      assertError(await patch(planId, { assignments: [] }, 'advisor'), 409, /submitted graduation plan cannot be changed/);
    }
    // A plan the Coordinator rejects goes back to Draft (113) and can be corrected again
    await GraduationPlan.updateOne({ _id: planId }, { status: 'Draft' });
    const res = await patch(planId, { assignments: [] }, 'advisor');
    assert.equal(res.status, 200, res.text);
  });
});

// From here: Omar has an empty draft (Hoda); Nour has an empty draft (otherAdvisor).

// Omar's complete plan: every core / huma course and 4 electives, within the limits
const OMAR_COMPLETE = [
  a('CSEN 102', 'Spring', '2026/2027'),
  a('NETW 501', 'Spring', '2026/2027'),
  a('DMET 501', 'Spring', '2026/2027'),
  a('ELEC 901', 'Spring', '2026/2027'),
  a('GERM 101', 'Summer Round 1', '2026/2027'),
  a('CSEN 201', 'Winter', '2027/2028'),
  a('ELEC 902', 'Winter', '2027/2028'),
  a('ELEC 903', 'Winter', '2027/2028'),
  a('ELEC 904', 'Winter', '2028/2029'),
];

// --- Req 106 ---------------------------------------------------------------------------

describe("Req 106: a draft is private to the student's assigned Advisor", () => {
  it('only that Advisor can open a draft; everyone else gets 404', SLOW, async () => {
    const nourPlan = await planOf('58-1002');
    const res = await view(nourPlan, 'otherAdvisor');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.graduationPlan.status, 'Draft');
    for (const who of ['advisor', 'coordinator', 'nour']) {
      assertError(await view(nourPlan, who), 404, 'Graduation plan not found');
    }
    assertError(await view(nourPlan, 'administrator'), 403);
    assertError(await view(nourPlan), 401);
  });

  it('a draft is not a pending request in the advising list', SLOW, async () => {
    const res = await as(api().get('/api/advising/students/58-1001'), 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.ok(!res.body.student.pendingRequestTypes.includes('graduation_plan'));
  });
});

// --- Req 107 ---------------------------------------------------------------------------

describe('Req 107: the assigned Advisor submits a finished plan', () => {
  let omarPlan;
  before(async () => {
    omarPlan = await planOf('58-1001');
  });

  it('refuses an unfinished plan and lists what is missing', SLOW, async () => {
    const res = await submit(omarPlan, 'advisor');
    assertError(res, 400, /^The plan cannot be submitted: /);
    assert.match(res.body.message, /5 courses still to place: CSEN 102, CSEN 201, DMET 501, GERM 101 and NETW 501/);
    assert.match(res.body.message, /4 more electives needed: 4 are required \(0 passed, 0 in the plan\)/);
  });

  it('refuses a plan missing one failed course without an approved exit exam', SLOW, async () => {
    const res = await patch(omarPlan, { assignments: OMAR_COMPLETE.filter((x) => x.courseCode !== 'NETW 501') }, 'advisor');
    assert.equal(res.status, 200, res.text);
    assertError(await submit(omarPlan, 'advisor'), 400, /1 course still to place: NETW 501$/);
    assert.equal((await GraduationPlan.findById(omarPlan)).status, 'Draft');
  });

  it("only the student's assigned Advisor can submit", SLOW, async () => {
    assertError(await submit(omarPlan, 'otherAdvisor'), 403);
    assertError(await submit(omarPlan, 'coordinator'), 403);
    assertError(await submit('0123456789abcdef01234567', 'advisor'), 404);
  });

  it('submits a complete plan, which becomes read-only', SLOW, async () => {
    const saved = await patch(omarPlan, { assignments: OMAR_COMPLETE }, 'advisor');
    assert.equal(saved.status, 200, saved.text);
    const res = await submit(omarPlan, 'advisor');
    assert.equal(res.status, 200, res.text);
    const plan = res.body.graduationPlan;
    assert.equal(plan.status, 'Submitted');
    assert.ok(Date.now() - new Date(plan.submittedAt).getTime() < 60_000);
    assert.deepEqual(plan.unassignedCourses, []);
    assert.deepEqual(plan.electives, { required: 4, passed: 0, assigned: 4, stillNeeded: 0 });
    assert.equal(plan.graduatesOnTime, true);

    // Req 120: the Coordinator is told the plan waits for their decision
    const note = await Notification.findOne({ user: world.users.coordinator._id, title: 'Graduation plan submitted' }).lean();
    assert.match(note?.message ?? '', /submitted a graduation plan for .*\(58-1001\)\. It is waiting for your decision\.$/);

    assertError(await patch(omarPlan, { assignments: [] }, 'advisor'), 409, /cannot be changed/);
    assertError(await remove(omarPlan, 'advisor'), 409, /cannot be deleted/);
    assertError(await submit(omarPlan, 'advisor'), 409, /already been submitted/);
  });

  it('a submitted plan is visible to the Advisor who submitted it and the Coordinator only', SLOW, async () => {
    for (const who of ['advisor', 'coordinator']) {
      const res = await view(omarPlan, who);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.graduationPlan.status, 'Submitted');
      assert.equal(res.body.graduationPlan.createdBy.fullName, 'Hoda Samir');
    }
    assertError(await view(omarPlan, 'otherAdvisor'), 404);
    assertError(await view(omarPlan, 'omar'), 404);
  });

  it('shows the student as having a pending graduation plan in the advising list', SLOW, async () => {
    const details = await as(api().get('/api/advising/students/58-1001'), 'advisor');
    assert.ok(details.body.student.pendingRequestTypes.includes('graduation_plan'));
    const filtered = await as(api().get('/api/advising/students?pendingType=graduation_plan'), 'advisor');
    assert.deepEqual(filtered.body.students.map((s) => s.studentId), ['58-1001']);
  });

  it('once accepted, the student sees it too (114)', SLOW, async () => {
    await GraduationPlan.updateOne({ _id: omarPlan }, { status: 'Accepted' });
    assert.equal((await view(omarPlan, 'omar')).status, 200);
    assertError(await view(omarPlan, 'nour'), 404);
  });
});

// --- Req 105 ---------------------------------------------------------------------------

describe('Req 105: the assigned Advisor deletes a draft', () => {
  it("only the student's assigned Advisor can delete it", SLOW, async () => {
    const nourPlan = await planOf('58-1002');
    assertError(await remove(nourPlan, 'advisor'), 403, /assigned Advisor/);
    assertError(await remove(nourPlan, 'coordinator'), 403);
    assertError(await remove('not-an-id', 'otherAdvisor'), 400, /planId/);
  });

  it('deletes the draft, so a new plan can be created for the student', SLOW, async () => {
    const nourPlan = await planOf('58-1002');
    const res = await remove(nourPlan, 'otherAdvisor');
    assert.equal(res.status, 204, res.text);
    assert.equal(res.text, '');
    assert.equal(await GraduationPlan.countDocuments({ studentId: '58-1002' }), 0);
    assertError(await remove(nourPlan, 'otherAdvisor'), 404);
    const again = await post({ studentId: '58-1002', assignments: [] }, 'otherAdvisor');
    assert.equal(again.status, 201, again.text);
  });
});

// --- Req 110 ---------------------------------------------------------------------------
// From here: Omar's plan is Accepted (submitted by Hoda); Nour has an empty draft (otherAdvisor).

describe('Req 110: view submitted graduation plans and their statuses', () => {
  const list = (who) => as(api().get(PLANS), who);
  const ids = (res) => res.body.graduationPlans.map((p) => p.student.studentId);

  it('the Coordinator sees every submitted plan, never a private draft', SLOW, async () => {
    const res = await list('coordinator');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['graduationPlans']);
    assert.deepEqual(res.body.graduationPlans.length, 1);
    const [row] = res.body.graduationPlans;
    assert.deepEqual(Object.keys(row).sort(), [
      'canEdit',
      'graduatesOnTime',
      'id',
      'lastSemester',
      'status',
      'student',
      'submittedAt',
      'submittedBy',
    ]);
    assert.deepEqual(row.student, { studentId: '58-1001', fullName: 'Omar Hassan' });
    assert.deepEqual(row.submittedBy, { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' });
    assert.equal(row.status, 'Accepted');
    assert.ok(row.submittedAt);
    // OMAR_COMPLETE ends with ELEC 904 in Winter 2028/2029: semester 9, on time
    assert.equal(row.graduatesOnTime, true);
    assert.equal(row.lastSemester, 9);
  });

  it('an Advisor sees only the plans they submitted; never a draft', SLOW, async () => {
    assert.deepEqual(ids(await list('advisor')), ['58-1001']); // Hoda submitted Omar's plan
    assert.deepEqual(ids(await list('otherAdvisor')), []); // Nour's plan is still a private draft
    assertError(await view(await planOf('58-1001'), 'otherAdvisor'), 404);
  });

  it('shows a plan after semester 10 as not graduating on time', SLOW, async () => {
    // Nour (DMET semester 4): semester 10 is Winter 2029/2030; one added semester is Spring 2029/2030 (11)
    const nourPlan = await planOf('58-1002');
    await GraduationPlan.updateOne(
      { _id: nourPlan },
      {
        status: 'Submitted',
        submittedAt: new Date(),
        submittedBy: world.users.otherAdvisor._id,
        extraSemesters: 1,
        terms: [
          {
            academicYear: '2029/2030',
            season: 'Spring',
            courses: [{ courseCode: 'DMET 101', courseName: 'Media Basics', creditHours: 4, courseType: 'core' }],
          },
        ],
      }
    );
    const res = await list('coordinator');
    const nour = res.body.graduationPlans.find((p) => p.student.studentId === '58-1002');
    assert.equal(nour.status, 'Submitted');
    assert.equal(nour.graduatesOnTime, false);
    assert.equal(nour.lastSemester, 11);
    assert.deepEqual(nour.submittedBy.fullName, world.users.otherAdvisor.fullName);
    // Newest submission first
    assert.deepEqual(ids(res), ['58-1002', '58-1001']);
    assert.deepEqual(ids(await list('otherAdvisor')), ['58-1002']); // only the one they submitted
  });

  it('a rejected plan stays in the lists, and its Advisor can correct and resubmit it (113)', SLOW, async () => {
    const omarPlan = await planOf('58-1001');
    await GraduationPlan.updateOne({ _id: omarPlan }, { status: 'Rejected' });
    const row = (await list('coordinator')).body.graduationPlans.find((p) => p.student.studentId === '58-1001');
    assert.equal(row.status, 'Rejected');

    const edited = await patch(omarPlan, { assignments: OMAR_COMPLETE }, 'advisor');
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.body.graduationPlan.status, 'Rejected'); // still listed until resubmitted
    const resubmitted = await submit(omarPlan, 'advisor');
    assert.equal(resubmitted.status, 200, resubmitted.text);
    assert.equal(resubmitted.body.graduationPlan.status, 'Submitted');
    assert.deepEqual(resubmitted.body.graduationPlan.submittedBy, {
      fullName: 'Hoda Samir',
      gucEmail: 'hoda.samir@guc.edu.eg',
    });
  });

  it('is for Advisors and Coordinators only', SLOW, async () => {
    assertError(await list(), 401);
    assertError(await list('omar'), 403);
    assertError(await list('administrator'), 403);
  });
});

// --- Reqs 111-113 (minimal) --------------------------------------------------------------
// From here: Omar's and Nour's plans are both Submitted (Omar by Hoda, Nour by otherAdvisor).

describe('Reqs 111-112: filter and search the submitted plans', () => {
  const list = (query) => as(api().get(`${PLANS}${query}`), 'coordinator');
  const ids = (res) => res.body.graduationPlans.map((p) => p.student.studentId).sort();
  // Today in Cairo (the day the plans were submitted), as YYYY-MM-DD
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());

  it('filters by Advisor, status and submission date', SLOW, async () => {
    assert.deepEqual(ids(await list(`?advisor=${world.users.advisor._id}`)), ['58-1001']);
    assert.deepEqual(ids(await list('?status=Submitted')), ['58-1001', '58-1002']);
    assert.deepEqual(ids(await list('?status=Accepted')), []);
    assert.deepEqual(ids(await list(`?submittedOn=${today}`)), ['58-1001', '58-1002']);
    assert.deepEqual(ids(await list('?submittedOn=2020-01-01')), []);
    assertError(await list('?submittedOn=2026-02-30'), 400, /YYYY-MM-DD/);
  });

  it("searches by student ID or the Advisor's name or GUC email", SLOW, async () => {
    assert.deepEqual(ids(await list('?search=58-1002')), ['58-1002']);
    assert.deepEqual(ids(await list('?search=hoda.samir@guc')), ['58-1001']);
    assert.deepEqual(ids(await list('?search=Samir')), ['58-1001']);
    assert.deepEqual(ids(await list('?search=nobody')), []);
  });
});

describe('Req 113: the Coordinator accepts or rejects a submitted plan', () => {
  const decide = (id, body, who = 'coordinator') => as(api().post(`${PLANS}/${id}/decision`).send(body), who);

  it('rejects with a note: the plan goes back to the Advisor, who sees the note', SLOW, async () => {
    const nourPlan = await planOf('58-1002');
    const res = await decide(nourPlan, { decision: 'Rejected', responseNote: 'Spread the courses more evenly' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.graduationPlan.status, 'Rejected');
    assert.equal(res.body.graduationPlan.decision.responseNote, 'Spread the courses more evenly');
    const advisorView = await view(nourPlan, 'otherAdvisor');
    assert.equal(advisorView.body.graduationPlan.decision.decidedBy.fullName, world.users.coordinator.fullName);

    // Req 117: the student is told, with the note
    const note = await Notification.findOne({ user: world.users.nour._id, type: 'graduation_plan_decision' }).lean();
    assert.equal(note?.title, 'Your graduation plan was rejected');
    assert.match(note.message, /Spread the courses more evenly$/);
  });

  it('accepts with a note: the student can now see the plan (114)', SLOW, async () => {
    const omarPlan = await planOf('58-1001');
    const res = await decide(omarPlan, { decision: 'Accepted', responseNote: 'Approved' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.graduationPlan.status, 'Accepted');
    assert.equal((await view(omarPlan, 'omar')).status, 200);

    // Req 117: the student is told once
    const notes = await Notification.find({ user: world.users.omar._id, type: 'graduation_plan_decision' }).lean();
    assert.deepEqual(notes.map((n) => n.title), ['Your graduation plan was accepted']);
  });

  it('only a submitted plan, only a Coordinator, and always a note', SLOW, async () => {
    const omarPlan = await planOf('58-1001');
    assertError(await decide(omarPlan, { decision: 'Rejected', responseNote: 'x' }), 409, /Only a submitted/);
    assertError(await decide(omarPlan, { decision: 'Accepted', responseNote: 'x' }, 'advisor'), 403);
    assertError(await decide(omarPlan, { decision: 'Accepted' }), 400, /responseNote/);
    assertError(await decide(omarPlan, { decision: 'Maybe', responseNote: 'x' }), 400, /decision/);
  });
});

// --- Req 114 (minimal) -------------------------------------------------------------------
// From here: Omar's plan is Accepted, Nour's is Rejected.

describe('Req 114: the advising student views their accepted plan', () => {
  const mine = (who) => as(api().get(`${PLANS}/mine`), who);

  it('shows the plan once the Coordinator accepted it', SLOW, async () => {
    const res = await mine('omar');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.graduationPlan.status, 'Accepted');
    assert.equal(res.body.graduationPlan.student.studentId, '58-1001');
  });

  it('shows nothing before acceptance, and only to students', SLOW, async () => {
    const res = await mine('nour'); // rejected
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { graduationPlan: null });
    assertError(await mine('advisor'), 403);
    assertError(await mine(), 401);
  });
});

// --- The bachelor semester (minimal) -----------------------------------------------------
// BACH 800 (the bachelor project) joins the catalogue here. Nour (DMET semester 4) is in semester 8
// in Winter 2028/2029; her plan (otherAdvisor) is editable. Where BACH 800 goes is her bachelor semester.

describe('Graduation plans: the bachelor semester', () => {
  const W8 = (code) => a(code, 'Winter', '2028/2029');
  const nourPatch = async (assignments) => patch(await planOf('58-1002'), { extraSemesters: 0, assignments }, 'otherAdvisor');

  before(async () => {
    await Course.create({
      code: 'BACH 800',
      name: 'Bachelor Project',
      lectureHours: 2,
      creditHours: 2,
      courseType: 'core',
      faculty: 'MET',
      recommendedFor: [{ major: 'CSEN', semester: 8 }, { major: 'DMET', semester: 8 }],
      offeringSeasons: ['Winter', 'Spring'],
    });
  });

  it('is a remaining course, usually placed in the semester-8 term', SLOW, async () => {
    const res = await planning('58-1002', 'otherAdvisor');
    assert.ok(res.body.planning.remainingCourses.some((c) => c.courseCode === 'BACH 800'));
    assert.deepEqual(res.body.planning.bachelorProject, {
      courseCode: 'BACH 800',
      done: false,
      suggestedTerm: { academicYear: '2028/2029', season: 'Winter' },
      scheduledTerm: null,
    });
  });

  it('allows at most 2 core courses and 2 humanities beside it, and nothing else', SLOW, async () => {
    assertError(await nourPatch([W8('BACH 800'), W8('ELEC 901')]), 400, /Only core courses and humanities can go in the bachelor semester.*ELEC 901/);
    assertError(await nourPatch(['BACH 800', 'MATH 101', 'PHYS 101', 'CSEN 102'].map(W8)), 400, /Too many core courses in the bachelor semester.*: 3, at most 2/);
    assertError(await nourPatch([a('BACH 800', 'Summer Round 1', '2026/2027')]), 400, /BACH 800 isn't offered in Summer/);
  });

  it('has no hour limit, and the plan says whether the student is eligible by then', SLOW, async () => {
    const res = await nourPatch(['BACH 800', 'MATH 101', 'PHYS 101'].map(W8));
    assert.equal(res.status, 200, res.text);
    const plan = res.body.graduationPlan;
    assert.equal(plan.bachelorDone, false);
    assert.deepEqual([plan.bachelorTerm.name, plan.bachelorTerm.semester, plan.bachelorTerm.coreCourses], ['Winter 2028/2029', 8, 2]);
    assert.ok(plan.terms.find((t) => t.name === 'Winter 2028/2029').isBachelor);
    assert.ok(plan.hourLimits.find((l) => l.name === 'Winter 2028/2029').bachelor);
    // DMET 501 (semester 5) is neither passed nor placed before it
    assert.equal(plan.bachelorEligibility.eligible, false);
    assert.ok(plan.bachelorEligibility.incompleteCourses.includes('DMET 501'));
  });

  it('cannot be submitted while the bachelor project is not placed', SLOW, async () => {
    const saved = await nourPatch([]);
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.body.graduationPlan.bachelorTerm, null);
    assertError(await submit(await planOf('58-1002'), 'otherAdvisor'), 400, /still to place: .*BACH 800/);
  });
});
