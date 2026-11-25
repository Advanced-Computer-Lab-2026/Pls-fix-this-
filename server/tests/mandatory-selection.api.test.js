// API tests for req 63 (select the mandatory courses to include in an advising student's draft),
// run against Timeplex_test with Team 3's offerings and Team 4's draft schedules for real.
// Omar (58-1001, Hoda's, CSEN semester 5, probation: 23 allowed hours) must take CSEN 102 (absent),
// CSEN 201 (never taken) and NETW 501 (failed). In the upcoming Spring term CSEN 102 and NETW 501
// have a published offering and CSEN 201 has none.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import { Schedule } from '../src/modules/schedules/schedules.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const SELECTION = '/api/advising/students/58-1001/mandatory-selection';

let world;
let termId;
const offerings = {};

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const get = (path, who = 'advisor') => as(api().get(path), who);
const select = (courses, who = 'advisor', body = {}) => as(api().post(SELECTION).send({ termId, courses, ...body }), who);
const view = (who = 'advisor') => get(`${SELECTION}?termId=${termId}`, who);

function assertStatus(res, status) {
  assert.equal(res.status, status, `expected ${status} but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  termId = String(world.closedTerm._id);
  // The draft is built before the term's advising deadline (staff are blocked after it too), so this
  // upcoming term gets a deadline in the future; the last test moves it into the past
  await AcademicTerm.updateOne({ _id: termId }, { advisingDeadline: new Date(Date.now() + 30 * 86_400_000) });
  for (const code of ['CSEN 102', 'NETW 501']) {
    offerings[code] = String(
      (
        await CourseOffering.create({
          course: world.courses[code]._id,
          term: world.closedTerm._id,
          eligibleGroups: [{ major: 'CSEN', semester: 5 }],
          groupKeys: ['CSEN-5'],
          status: 'published',
          createdBy: world.users.administrator._id,
        })
      )._id
    );
  }
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('Req 63: select the mandatory courses to include in an advising student\'s schedule', () => {
  it('needs the draft first (Team 4, req 62)', SLOW, async () => {
    assertError(await view(), 404, /create the draft first/);
    const created = await as(api().post(`/api/students/${world.users.omar._id}/draft-schedule`).send({ termId }), 'advisor');
    assertStatus(created, 201);
  });

  it('lists the mandatory courses offered in the term, with the draft and its hours', SLOW, async () => {
    const res = await view();
    assertStatus(res, 200);
    assert.deepEqual(Object.keys(res.body), ['mandatorySelection']);
    const { draft, hours, mandatoryCourses, otherCourses } = res.body.mandatorySelection;
    assert.equal(draft.status, 'Draft');
    assert.equal(draft.editable, true);
    assert.equal(hours.allowed, 23);
    assert.equal(hours.selected, 0);
    // CSEN 201 has no published offering in the term, so it is not offered here
    assert.deepEqual(
      mandatoryCourses.map((c) => [c.courseCode, c.reason, c.creditHours, c.inDraft, c.offerings.map((o) => o.offeringId)]),
      [
        ['CSEN 102', 'unattended', 4, false, [offerings['CSEN 102']]],
        ['NETW 501', 'failed', 4, false, [offerings['NETW 501']]],
      ]
    );
    assert.deepEqual(otherCourses, []);
  });

  it('adds the selected courses to the draft as mandatory ones, using up the hours', SLOW, async () => {
    const res = await select([{ courseCode: 'CSEN 102', offeringId: offerings['CSEN 102'] }]);
    assertStatus(res, 200);
    const { hours, mandatoryCourses } = res.body.mandatorySelection;
    assert.equal(hours.selected, 4);
    assert.equal(hours.remaining, 19);
    assert.deepEqual(mandatoryCourses.map((c) => [c.courseCode, c.inDraft]), [['CSEN 102', true], ['NETW 501', false]]);

    // Team 4 sees it: in the draft, marked mandatory, and their remove (req 72) refuses it
    const draft = await get(`/api/students/${world.users.omar._id}/draft-schedule?termId=${termId}`);
    assertStatus(draft, 200);
    assert.deepEqual(draft.body.schedule.courses.map((c) => [c.courseCode, c.mandatory]), [['CSEN 102', true]]);
    const courseId = draft.body.schedule.courses[0].courseId;
    const removed = await as(api().delete(`/api/students/${world.users.omar._id}/draft-schedule/courses/${courseId}?termId=${termId}`), 'advisor');
    assertError(removed, 400, /mandatory course/);
  });

  it('refuses a course already in the draft, not offered, twice, or with another offering', SLOW, async () => {
    assertError(await select([{ courseCode: 'CSEN 102', offeringId: offerings['CSEN 102'] }]), 409, /already in the draft/);
    assertError(await select([{ courseCode: 'CSEN 201', offeringId: offerings['CSEN 102'] }]), 400, /not a mandatory course offered/);
    assertError(await select([{ courseCode: 'MATH 101', offeringId: offerings['CSEN 102'] }]), 400, /not a mandatory course offered/);
    const twice = { courseCode: 'NETW 501', offeringId: offerings['NETW 501'] };
    assertError(await select([twice, twice]), 400, /selected twice/);
    assertError(await select([{ courseCode: 'NETW 501', offeringId: offerings['CSEN 102'] }]), 400, /published offerings of NETW 501/);
  });

  it('validates the body and the term', SLOW, async () => {
    assertError(await select([]), 400, /courses/);
    assertError(await select([{ courseCode: 'NETW 501', offeringId: 'abc' }]), 400, /offeringId/);
    assertError(await get(SELECTION), 400, /termId/);
  });

  it("is for the student's own Advisor or a Coordinator", SLOW, async () => {
    assertError(await view('otherAdvisor'), 403);
    for (const who of ['administrator', 'omar']) assertError(await view(who), 403);
    assertError(await view(null), 401);
    const coordinator = await view('coordinator');
    assertStatus(coordinator, 200);
  });

  it('refuses changes once the schedule is no longer a draft', SLOW, async () => {
    await Schedule.updateOne({ student: world.users.omar._id, termId: world.closedTerm._id }, { status: 'Processed' });
    const res = await select([{ courseCode: 'NETW 501', offeringId: offerings['NETW 501'] }], 'coordinator');
    assertError(res, 409, /The schedule is Processed/);
    assert.equal((await view('coordinator')).body.mandatorySelection.draft.editable, false);
  });

  it('refuses changes after the advising deadline, for staff too (403)', SLOW, async () => {
    await Schedule.updateOne({ student: world.users.omar._id, termId: world.closedTerm._id }, { status: 'Draft' });
    await AcademicTerm.updateOne({ _id: termId }, { advisingDeadline: new Date(Date.now() - 86_400_000) });
    const res = await select([{ courseCode: 'NETW 501', offeringId: offerings['NETW 501'] }], 'coordinator');
    assertError(res, 403, /advising deadline/);
  });
});
