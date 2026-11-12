// API tests for req 103 (an Advisor creates a graduation plan), run against Timeplex_test with
// the shared Team 5 world. Expected values are written out from the requirements.
//   Omar 58-1001: CSEN semester 5, probation. Passed MATH 101 and PHYS 101.
//   Remaining (CSEN): CSEN 102, CSEN 201, DMET 501, NETW 501, GERM 101 (huma, Summer only), and the
//   electives CSEN 301 + ELEC 901-904 (added below so a plan can reach 4 electives).
//   Running term: Winter 2026/2027, so the plan is Spring 26/27, Summer 26/27 (2 rounds), Winter 27/28.
//   Limits (req 59): Spring = semester 6 -> ceil(30 x 0.75) = 23; Summer shares 23; Winter = semester 7 -> 21.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import Course from '../src/modules/courses/courses.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const PLANS = '/api/graduation-plans';

let world;

const post = (body, who) => {
  const request = api().post(PLANS).send(body);
  return who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request;
};
const omar = (assignments) => ({ studentId: '58-1001', assignments });
const planning = (studentId, who) => {
  const request = api().get(`${PLANS}/students/${studentId}/planning`);
  return who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request;
};

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  // CSEN 201 needs CSEN 102; GERM 101 is only offered in Summer
  await Course.updateOne({ code: 'CSEN 201' }, { prerequisites: [world.courses['CSEN 102']._id] });
  await Course.updateOne({ code: 'GERM 101' }, { offeringSeasons: ['Summer'] });
  // Enough electives (4, for both majors) for a student to be able to graduate within the year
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
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('Req 103: access', () => {
  it('needs a login', SLOW, async () => {
    assertError(await post(omar([])), 401);
  });

  it('is for Advisors only', SLOW, async () => {
    for (const who of ['coordinator', 'administrator', 'omar']) {
      assertError(await post(omar([]), who), 403);
    }
  });

  it('only works for an active advising student', SLOW, async () => {
    assertError(await post({ studentId: '61-1004', assignments: [] }, 'advisor'), 404); // normal
    assertError(await post({ studentId: '58-1003', assignments: [] }, 'advisor'), 404); // deactivated
    assertError(await post({ studentId: '99-9999', assignments: [] }, 'advisor'), 404); // unknown
  });

  it('rejects a badly shaped body', SLOW, async () => {
    assertError(await post({ studentId: 'TEST001' }, 'advisor'), 400, /XX-XXXX/);
    assertError(await post(omar([{ courseCode: 'CSEN 102', season: 'Autumn' }]), 'advisor'), 400);
    assertError(await post(omar([{ season: 'Spring' }]), 'advisor'), 400);
  });
});

describe('Req 103: planning options (before a plan exists)', () => {
  it('gives the terms, limits, remaining courses and electives to plan with', SLOW, async () => {
    const res = await planning('58-1001', 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['planning']);
    const { planning: p } = res.body;
    assert.deepEqual(p.terms.map((t) => t.name), [
      'Spring 2026/2027',
      'Summer Round 1 2026/2027',
      'Summer Round 2 2026/2027',
      'Winter 2027/2028',
    ]);
    assert.deepEqual(p.hourLimits.map((l) => [l.name, l.maxHours]), [
      ['Spring 2026/2027', 23],
      ['Summer 2026/2027', 23],
      ['Winter 2027/2028', 21],
    ]);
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
    assert.deepEqual(p.graduatingWithinYear, { eligible: true, reasons: [] });
    const csen201 = p.remainingCourses.find((c) => c.courseCode === 'CSEN 201');
    assert.deepEqual(csen201.prerequisites, [{ courseCode: 'CSEN 102', courseName: 'Introduction to Computer Science' }]);
    assert.deepEqual(p.electives, { required: 4, passed: 0 });
    assert.equal(p.hasPlan, false);
    assert.equal(p.graduationPlan, null);
  });

  it('refuses a student who cannot finish in the next two semesters and Summer', SLOW, async () => {
    // DMET 101 (Nour's, DMET only) offered in no season: it can never be placed
    await Course.updateOne({ code: 'DMET 101' }, { offeringSeasons: [] });
    try {
      const options = await planning('58-1002', 'advisor');
      assert.equal(options.status, 200, options.text);
      assert.equal(options.body.planning.graduatingWithinYear.eligible, false);
      assert.deepEqual(options.body.planning.graduatingWithinYear.reasons, [
        "DMET 101 not offered in any of the plan's terms",
      ]);
      const res = await post({ studentId: '58-1002', assignments: [] }, 'advisor');
      assertError(res, 409, /only for a student who can finish in the next two semesters and Summer: DMET 101/);
      assert.equal(await GraduationPlan.countDocuments({ studentId: '58-1002' }), 0);
    } finally {
      await Course.updateOne({ code: 'DMET 101' }, { offeringSeasons: ['Winter', 'Spring'] });
    }
  });

  it('is for Advisors only, for active advising students', SLOW, async () => {
    assertError(await planning('58-1001'), 401);
    assertError(await planning('58-1001', 'coordinator'), 403);
    assertError(await planning('61-1004', 'advisor'), 404);
    assertError(await planning('TEST001', 'advisor'), 400, /XX-XXXX/);
  });
});

describe('Req 103: placement rules', () => {
  it('rejects a course outside its offering season', SLOW, async () => {
    const res = await post(omar([{ courseCode: 'GERM 101', season: 'Spring' }]), 'advisor');
    assertError(res, 400, /GERM 101 is not offered in Spring 2026\/2027/);
  });

  it('rejects a course placed before (or with) its prerequisite', SLOW, async () => {
    const res = await post(
      omar([
        { courseCode: 'CSEN 102', season: 'Winter' },
        { courseCode: 'CSEN 201', season: 'Spring' },
      ]),
      'advisor'
    );
    assertError(res, 400, /CSEN 201 in Spring 2026\/2027 must come after its prerequisite CSEN 102/);
  });

  it('rejects a term above its credit-hour limit (23 in Spring on probation)', SLOW, async () => {
    // DMET 501 made 20 hours for this test: 4 + 20 = 24 > 23, while 20 alone fits
    await Course.updateOne({ code: 'DMET 501' }, { creditHours: 20 });
    try {
      const res = await post(
        omar([
          { courseCode: 'CSEN 102', season: 'Spring' },
          { courseCode: 'DMET 501', season: 'Spring' },
        ]),
        'advisor'
      );
      assertError(res, 400, 'Spring 2026/2027 has 24 credit hours, above its limit of 23');
    } finally {
      await Course.updateOne({ code: 'DMET 501' }, { creditHours: 4 });
    }
  });

  it('rejects passed courses as not remaining', SLOW, async () => {
    const res = await post(omar([{ courseCode: 'MATH 101', season: 'Spring' }]), 'advisor');
    assertError(res, 400, /MATH 101 is not a remaining course/);
  });

  it('reports every problem at once', SLOW, async () => {
    const res = await post(
      omar([
        { courseCode: 'MATH 101', season: 'Spring' },
        { courseCode: 'GERM 101', season: 'Winter' },
      ]),
      'advisor'
    );
    assertError(res, 400);
    assert.match(res.body.message, /MATH 101/);
    assert.match(res.body.message, /GERM 101/);
    assert.equal(await GraduationPlan.countDocuments(), 0);
  });
});

describe('Req 103: creating a plan', () => {
  let created;

  it('creates a private draft with the next Spring, Summer rounds and Winter', SLOW, async () => {
    const res = await post(
      omar([
        { courseCode: 'CSEN 102', season: 'Spring' },
        { courseCode: 'NETW 501', season: 'Spring' },
        { courseCode: 'GERM 101', season: 'Summer Round 1' },
        { courseCode: 'CSEN 201', season: 'Winter' },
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
    assert.deepEqual(
      created.terms.map((t) => [t.name, t.creditHours, t.courses.map((c) => c.courseCode)]),
      [
        ['Spring 2026/2027', 8, ['CSEN 102', 'NETW 501']],
        ['Summer Round 1 2026/2027', 4, ['GERM 101']],
        ['Summer Round 2 2026/2027', 0, []],
        ['Winter 2027/2028', 4, ['CSEN 201']],
      ]
    );
    assert.deepEqual(
      created.hourLimits.map((l) => [l.name, l.semester, l.maxHours, l.assignedHours]),
      [
        ['Spring 2026/2027', 6, 23, 8],
        ['Summer 2026/2027', 6, 23, 4],
        ['Winter 2027/2028', 7, 21, 4],
      ]
    );
    // Unfinished is fine for a draft: DMET 501 is still to place, and one elective chosen of 4
    assert.deepEqual(created.unassignedCourses.map((c) => c.courseCode), ['DMET 501']);
    assert.deepEqual(created.electives, { required: 4, passed: 0, assigned: 0, stillNeeded: 4 });
  });

  it('saves who created it and the course details', SLOW, async () => {
    const stored = await GraduationPlan.findById(created.id).lean();
    assert.equal(String(stored.createdBy), String(world.users.advisor._id));
    assert.equal(stored.studentId, '58-1001');
    assert.deepEqual(stored.terms[0].courses[0], {
      courseCode: 'CSEN 102',
      courseName: 'Introduction to Computer Science',
      creditHours: 4,
      courseType: 'core',
    });
  });

  it('allows only one plan per student, whoever the Advisor is', SLOW, async () => {
    assertError(await post(omar([]), 'otherAdvisor'), 409, /already has a graduation plan/);
  });

  it('accepts an empty plan as a draft for another student', SLOW, async () => {
    const res = await post({ studentId: '58-1002' }, 'otherAdvisor');
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.graduationPlan.terms.every((t) => t.courses.length === 0), true);
    // Nour: DMET semester 4, good standing -> Spring = sem 5 (30), Winter = sem 6 (30)
    assert.deepEqual(res.body.graduationPlan.hourLimits.map((l) => l.maxHours), [30, 30, 30]);
  });
});

describe('Req 103: planning options (after a plan exists)', () => {
  it('shows the creating Advisor their plan', SLOW, async () => {
    const res = await planning('58-1001', 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.planning.hasPlan, true);
    assert.equal(res.body.planning.graduationPlan.status, 'Draft');
    assert.equal(res.body.planning.graduationPlan.createdBy.fullName, 'Hoda Samir');
  });

  it('keeps the draft private from other Advisors (106)', SLOW, async () => {
    const res = await planning('58-1001', 'otherAdvisor');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.planning.hasPlan, true);
    assert.equal(res.body.planning.graduationPlan, null);
  });
});

describe('Req 104: the creating Advisor updates a draft plan', () => {
  let planId;
  const patch = (id, body, who) => {
    const request = api().patch(`${PLANS}/${id}`).send(body);
    return who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request;
  };

  before(async () => {
    planId = String((await GraduationPlan.findOne({ studentId: '58-1001' }))._id);
  });

  it('replaces the assignments and keeps it a draft', SLOW, async () => {
    const before = await GraduationPlan.findById(planId).lean();
    const res = await patch(
      planId,
      {
        assignments: [
          { courseCode: 'CSEN 102', season: 'Spring' },
          { courseCode: 'DMET 501', season: 'Spring' },
          { courseCode: 'CSEN 301', season: 'Winter' },
          { courseCode: 'CSEN 201', season: 'Winter' },
        ],
      },
      'advisor'
    );
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['graduationPlan']);
    const plan = res.body.graduationPlan;
    assert.equal(plan.id, planId);
    assert.equal(plan.status, 'Draft');
    assert.deepEqual(
      plan.terms.map((t) => [t.season, t.courses.map((c) => c.courseCode)]),
      [
        ['Spring', ['CSEN 102', 'DMET 501']],
        ['Summer Round 1', []],
        ['Summer Round 2', []],
        ['Winter', ['CSEN 301', 'CSEN 201']],
      ]
    );
    // NETW 501 and GERM 101 were taken out, so they are unassigned again
    assert.deepEqual(plan.unassignedCourses.map((c) => c.courseCode).sort(), ['GERM 101', 'NETW 501']);
    assert.deepEqual(plan.electives, { required: 4, passed: 0, assigned: 1, stillNeeded: 3 });
    const after = await GraduationPlan.findById(planId).lean();
    assert.ok(after.updatedAt > before.updatedAt);
  });

  it('can clear every assignment', SLOW, async () => {
    const res = await patch(planId, { assignments: [] }, 'advisor');
    assert.equal(res.status, 200, res.text);
    assert.ok(res.body.graduationPlan.terms.every((t) => t.courses.length === 0));
  });

  it('runs the same checks as creating and leaves the plan unchanged on failure', SLOW, async () => {
    await patch(planId, { assignments: [{ courseCode: 'CSEN 102', season: 'Spring' }] }, 'advisor');
    const res = await patch(
      planId,
      {
        assignments: [
          { courseCode: 'CSEN 201', season: 'Spring' },
          { courseCode: 'GERM 101', season: 'Winter' },
        ],
      },
      'advisor'
    );
    assertError(res, 400);
    assert.match(res.body.message, /CSEN 201 requires CSEN 102/);
    assert.match(res.body.message, /GERM 101 is not offered in Winter 2027\/2028/);
    const stored = await GraduationPlan.findById(planId).lean();
    assert.deepEqual(stored.terms.flatMap((t) => t.courses.map((c) => c.courseCode)), ['CSEN 102']);
  });

  it('is only for the Advisor who created the plan', SLOW, async () => {
    assertError(await patch(planId, { assignments: [] }), 401);
    assertError(await patch(planId, { assignments: [] }, 'otherAdvisor'), 403, /Only the Advisor who created/);
    assertError(await patch(planId, { assignments: [] }, 'coordinator'), 403);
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

// From here: Omar has an empty draft by Hoda (advisor); Nour has an empty draft by otherAdvisor.
const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const planOf = async (studentId) => String((await GraduationPlan.findOne({ studentId }))._id);
const save = (id, assignments) => as(api().patch(`${PLANS}/${id}`).send({ assignments }), 'advisor');
const submit = (id, who) => as(api().post(`${PLANS}/${id}/submit`), who);
const view = (id, who) => as(api().get(`${PLANS}/${id}`), who);
const remove = (id, who) => as(api().delete(`${PLANS}/${id}`), who);

// Omar's complete plan: every core / huma course and 4 electives, within the limits (23 / 23 / 21)
const OMAR_COMPLETE = [
  ...['CSEN 102', 'DMET 501', 'NETW 501', 'ELEC 901', 'ELEC 902'].map((courseCode) => ({ courseCode, season: 'Spring' })),
  { courseCode: 'GERM 101', season: 'Summer Round 1' },
  ...['CSEN 201', 'ELEC 903', 'ELEC 904'].map((courseCode) => ({ courseCode, season: 'Winter' })),
];

describe('Req 106: a draft is private to the Advisor who created it', () => {
  it('only the creating Advisor can open a draft; everyone else gets 404', SLOW, async () => {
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

describe('Req 107: the creating Advisor submits a finished plan', () => {
  let omarPlan;
  before(async () => {
    omarPlan = await planOf('58-1001');
  });

  it('refuses an unfinished plan and lists what is missing', SLOW, async () => {
    const res = await submit(omarPlan, 'advisor');
    assertError(res, 400, /^The plan cannot be submitted: /);
    assert.match(res.body.message, /not assigned: CSEN 102, CSEN 201, DMET 501, GERM 101, NETW 501/);
    assert.match(res.body.message, /At least 4 electives are required; the student has passed 0 and the plan assigns 0/);
  });

  it('refuses a plan missing one failed course without an approved exit exam', SLOW, async () => {
    await save(omarPlan, OMAR_COMPLETE.filter((a) => a.courseCode !== 'NETW 501'));
    assertError(await submit(omarPlan, 'advisor'), 400, /not assigned: NETW 501$/);
    assert.equal((await GraduationPlan.findById(omarPlan)).status, 'Draft');
  });

  it('only the creating Advisor can submit', SLOW, async () => {
    assertError(await submit(omarPlan, 'otherAdvisor'), 403);
    assertError(await submit(omarPlan, 'coordinator'), 403);
    assertError(await submit('0123456789abcdef01234567', 'advisor'), 404);
  });

  it('submits a complete plan, which becomes read-only', SLOW, async () => {
    await save(omarPlan, OMAR_COMPLETE);
    const res = await submit(omarPlan, 'advisor');
    assert.equal(res.status, 200, res.text);
    const plan = res.body.graduationPlan;
    assert.equal(plan.status, 'Submitted');
    assert.ok(Date.now() - new Date(plan.submittedAt).getTime() < 60_000);
    assert.deepEqual(plan.unassignedCourses, []);
    assert.deepEqual(plan.electives, { required: 4, passed: 0, assigned: 4, stillNeeded: 0 });

    assertError(await save(omarPlan, []), 409, /cannot be changed/);
    assertError(await remove(omarPlan, 'advisor'), 409, /cannot be deleted/);
    assertError(await submit(omarPlan, 'advisor'), 409, /already been submitted/);
  });

  it('a submitted plan is visible to its Advisor and the Coordinator, not other Advisors or the student', SLOW, async () => {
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

describe('Req 105: the creating Advisor deletes a draft', () => {
  it('only the creating Advisor can delete it', SLOW, async () => {
    const nourPlan = await planOf('58-1002');
    assertError(await remove(nourPlan, 'advisor'), 403, /Only the Advisor who created/);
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
    const again = await post({ studentId: '58-1002', assignments: [] }, 'advisor');
    assert.equal(again.status, 201, again.text);
  });
});
