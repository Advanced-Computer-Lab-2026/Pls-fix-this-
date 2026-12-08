// Tests for the chatbot's tools against Timeplex_test, with the real services and no model: each tool
// is run the way the assistant runs it (runTool), for the signed-in student, and must answer with
// small JSON in which ids, email addresses and piasters never appear. Students come from Team 5's
// fixture: Omar (advising, graded record, no schedule), Nour (advising, a draft schedule and a pending
// extra-hours request) and Laila (normal).
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { mockResend } from './helpers/emailFixtures.js';
import { ExtraHoursRequest, buildTeam5World } from './helpers/team5Fixtures.js';
import { getProfile } from '../src/modules/users/users.service.js';
import { ALL_TOOLS, runTool, toolsFor } from '../src/modules/chatbot/tools/index.js';
import { settle } from '../src/modules/chatbot/tools/common.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

let world;
const ctx = {};

// What auth puts on req.user, plus the student's profile: exactly what the chatbot service hands the tools
async function contextOf(user) {
  const reqUser = { id: String(user._id), name: user.fullName, email: user.gucEmail, role: user.role };
  return { user: reqUser, profile: await getProfile(reqUser.id) };
}

const toolNamed = (name) => ALL_TOOLS.find((tool) => tool.name === name);

// Runs a tool as the assistant would and parses what the model reads
async function ask(who, name, input = {}) {
  const text = await runTool(toolNamed(name), ctx[who], input);
  // Nothing the model reads may hold a Mongo id, an email address or a raw piaster amount
  assert.doesNotMatch(text, /[a-f0-9]{24}/, `${name} leaked an id: ${text.slice(0, 300)}`);
  assert.doesNotMatch(text, /@(student\.)?guc\.edu\.eg/, `${name} leaked an email address`);
  return JSON.parse(text);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  // The fixture writes Nour's pending request without courses (other tests only need it to exist);
  // a real request always has them, and the extra-hours service lists them
  await ExtraHoursRequest.collection.updateOne(
    { student: world.users.nour._id },
    { $set: { term: world.term._id, courses: [{ courseCode: 'CSEN 501', courseName: 'Databases I', creditHours: 3, isRepeated: false }] } }
  );
  for (const who of ['omar', 'nour', 'laila']) ctx[who] = await contextOf(world.users[who]);
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('tools for an advising student', () => {
  it("reads the academic history with the GPA, through the student's own university ID", SLOW, async () => {
    const history = await ask('omar', 'get_academic_history');
    assert.equal(typeof history.student.gpa, 'number');
    assert.ok(history.completedCourses.length > 0);
    assert.ok(Array.isArray(history.remainingCourses));
  });

  it('reads the latest transcript when no year is given, and refuses a year in the wrong format', SLOW, async () => {
    const transcript = await ask('omar', 'get_transcript');
    assert.ok(transcript.attendedYears.length > 0);
    const wrong = await ask('omar', 'get_transcript', { academicYear: '2024-2025' });
    assert.match(wrong.error, /not an academic year/);
  });

  it('reads the extra-hours requests the advisor made, with the pending one and its cost', SLOW, async () => {
    const requests = await ask('nour', 'get_my_requests');
    assert.equal(requests.extraHours.length, 1);
    assert.equal(requests.extraHours[0].decision, 'Pending');
    // The extra-hours module prices in pounds already: 3 new hours at 800
    assert.equal(requests.extraHours[0].cost.total, 2400);
    assert.deepEqual(requests.exitExams, []);
  });

  it("answers with the service's own reason when a draft schedule is still hidden", SLOW, async () => {
    const result = await ask('nour', 'get_my_timetable');
    assert.equal(typeof result.error, 'string');
  });

  it('reads the current term with its open deadlines', SLOW, async () => {
    const terms = await ask('omar', 'get_terms');
    assert.equal(terms.currentTerm.name, world.term.name);
    assert.equal(terms.currentTerm.stillOpen.advising, true);
    assert.match(terms.today, /^\d{4}-\d{2}-\d{2}$/);
    // The fixture's teaching started 25 days ago and ends in 50: the week the home page shows
    const { status, week, totalWeeks } = terms.currentTerm.teaching;
    assert.equal(status, 'teaching');
    assert.ok(week >= 1 && week <= totalWeeks, `week ${week} of ${totalWeeks}`);
  });

  it('reads the wallet in pounds, never in piasters', SLOW, async () => {
    const text = await runTool(toolNamed('get_wallet'), ctx.omar, {});
    assert.doesNotMatch(text, /"balance"|"amount"/);
  });

  it('reads the preferences of the current term', SLOW, async () => {
    const preferences = await ask('omar', 'get_my_preferences');
    assert.equal(preferences.error, undefined);
  });

  it('reads the notifications with the unread count', SLOW, async () => {
    const notifications = await ask('omar', 'get_notifications', { unreadOnly: true });
    assert.equal(typeof notifications.unreadCount, 'number');
    assert.ok(Array.isArray(notifications.notifications));
  });

  it('refuses a course code that is not one', SLOW, async () => {
    const result = await ask('omar', 'get_course_details', { courseCode: 'not a code!' });
    assert.match(result.error, /not a course code/);
  });
});

describe('tools for a normal student', () => {
  it('gets the swap tool and none of the advising tools', () => {
    const names = toolsFor(ctx.laila.profile.studentType).map((tool) => tool.name);
    assert.ok(names.includes('get_swap_options'));
    assert.ok(!names.includes('get_wallet') && !names.includes('get_academic_history'));
  });

  it('reads the swap situation in parts, even without a processed schedule', SLOW, async () => {
    const swaps = await ask('laila', 'get_swap_options');
    assert.deepEqual(Object.keys(swaps).sort(), ['groups', 'myRequests', 'requestsForMyGroup']);
  });
});

describe('the course catalogue tool (both student types)', () => {
  const codes = (answer) => answer.courses.map((course) => course.code);

  it('lists the whole catalogue with details, without deleted courses', SLOW, async () => {
    const all = await ask('laila', 'get_course_catalogue');
    assert.equal(all.searchedFor, 'the whole catalogue');
    assert.equal(all.found, 9);
    assert.ok(codes(all).includes('NETW 501'));
    assert.ok(!codes(all).includes('CSEN 199'), 'a deleted course is not in the catalogue');
  });

  it("filters by a major's semester, by type and by a code in any form", SLOW, async () => {
    assert.deepEqual(codes(await ask('omar', 'get_course_catalogue', { major: 'DMET', semester: 5 })), ['DMET 501', 'NETW 501']);
    assert.deepEqual(codes(await ask('laila', 'get_course_catalogue', { semester: 1, major: 'DMET' })), [
      'CSEN 102',
      'DMET 101',
      'MATH 101',
      'PHYS 101',
    ]);
    const huma = await ask('laila', 'get_course_catalogue', { courseType: 'huma' });
    assert.deepEqual(huma.courses, [
      {
        code: 'GERM 101',
        name: 'German I',
        creditHours: 4,
        type: 'humanities',
        recommendedFor: ['CSEN, any semester', 'DMET, any semester'],
        offeredIn: ['Winter', 'Spring'],
        prerequisites: [],
      },
    ]);
    assert.deepEqual(codes(await ask('laila', 'get_course_catalogue', { search: 'csen201' })), ['CSEN 201']);
    assert.deepEqual(codes(await ask('laila', 'get_course_catalogue', { search: 'networks', major: '' })), ['NETW 501']);
  });

  it('says when nothing matches, and refuses a major that does not exist', SLOW, async () => {
    const none = await ask('laila', 'get_course_catalogue', { search: 'astrophysics' });
    assert.equal(none.found, 0);
    assert.match(none.note, /No course/);
    const wrong = await ask('laila', 'get_course_catalogue', { major: 'LAW' });
    assert.match(wrong.error, /"major" must be one of/);
  });
});

describe('running a tool', () => {
  it('hides an unexpected failure from the model and logs it', async () => {
    const logged = mock.method(console, 'error', () => {});
    const broken = { name: 'broken', run: async () => { throw new Error('database exploded'); } };
    const text = await runTool(broken, ctx.omar, {});
    assert.deepEqual(JSON.parse(text), { error: 'This information could not be loaded right now.' });
    assert.equal(logged.mock.callCount(), 1);
    logged.mock.restore();
  });

  it('keeps the other parts of an answer when one part fails', async () => {
    const logged = mock.method(console, 'error', () => {});
    const parts = await Promise.all([settle(Promise.reject(new TypeError('bad data')), 'part a'), settle(Promise.resolve(['ok']))]);
    assert.deepEqual(parts, [{ error: 'This information could not be loaded right now.' }, ['ok']]);
    logged.mock.restore();
  });
});
