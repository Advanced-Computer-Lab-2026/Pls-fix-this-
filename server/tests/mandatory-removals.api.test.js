// API tests for Team 5's mandatory-course removal requests, run against Timeplex_test:
// 64 (an Advisor requests a removal), 65-67 (the Coordinator's list, search and filters),
// 68 (one request's details) and 69 (approve or reject with a response note).
// Expected bodies are written out from the requirements.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World, entry } from './helpers/team5Fixtures.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import Course from '../src/modules/courses/courses.model.js';
import MandatoryRemovalRequest from '../src/modules/mandatory-removals/mandatory-removals.model.js';
import { Schedule } from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const REMOVALS = '/api/mandatory-removals';
const ROW_KEYS = [
  'id',
  'student',
  'courseCode',
  'courseName',
  'creditHours',
  'reason',
  'pairedCourseCode',
  'requestedBy',
  'status',
  'submittedAt',
];
const DETAIL_KEYS = [...ROW_KEYS, 'details', 'responseNote', 'decidedBy', 'decidedAt', 'updatedAt'];
const HODA = { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' };
const DETAILS = 'The student is entitled to this exam according to the regulations.';

let world;

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const get = (path, who) => as(api().get(path), who);
const post = (body, who) => as(api().post(REMOVALS).send(body), who);

function assertStatus(res, status) {
  assert.equal(res.status, status, `expected ${status} but got ${res.status}: ${res.text}`);
}

// An advising student of Hoda's (CSEN semester 5) with the given graded attempts
async function advisingStudent(studentId, entries) {
  const student = await createUser('student', {
    fullName: `Student ${studentId}`,
    gucEmail: `s${studentId}@student.guc.edu.eg`,
    studentId,
    studentType: 'advising',
    major: 'CSEN',
    currentSemester: 5,
    advisingReasons: ['failed_courses'],
    advisorId: world.users.advisor._id,
  });
  await AcademicRecord.create({ student: student._id, studentId, entries });
  return student;
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  const c = world.courses;
  // Second makeup: PHYS 101 failed twice, the only failed course
  await advisingStudent('58-2001', [
    entry(c['MATH 101'], '2023/2024', 'Winter', 'A'),
    entry(c['PHYS 101'], '2023/2024', 'Winter', 'F'),
    entry(c['PHYS 101'], '2023/2024', 'Winter', 'F', 'First Makeup'),
    entry(c['CSEN 102'], '2023/2024', 'Winter', 'B'),
    entry(c['CSEN 201'], '2023/2024', 'Spring', 'B'),
  ]);
  // Second makeup refused: three failed courses
  await advisingStudent('58-2002', [
    entry(c['MATH 101'], '2023/2024', 'Winter', 'A'),
    entry(c['PHYS 101'], '2023/2024', 'Winter', 'F'),
    entry(c['PHYS 101'], '2023/2024', 'Winter', 'F', 'First Makeup'),
    entry(c['CSEN 102'], '2023/2024', 'Winter', 'F'),
    entry(c['CSEN 201'], '2023/2024', 'Spring', 'FF'),
  ]);
  // More than 157 completed hours, thanks to a 160-hour course outside the CSEN programme
  const bigCourse = await Course.create({
    code: 'PROJ 900',
    name: 'Long Project',
    lectureHours: 160,
    creditHours: 160,
    courseType: 'core',
    faculty: 'MET',
    recommendedFor: [],
  });
  await advisingStudent('58-2003', [
    entry(bigCourse, '2023/2024', 'Winter', 'A'),
    entry(c['MATH 101'], '2023/2024', 'Winter', 'A'),
    entry(c['PHYS 101'], '2023/2024', 'Winter', 'A'),
    entry(c['CSEN 102'], '2023/2024', 'Winter', 'F'),
    entry(c['CSEN 201'], '2023/2024', 'Spring', 'A'),
  ]);
  world.tokens.hoda = world.tokens.advisor;
  world.tokens.other = (await login(world.users.otherAdvisor)).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

// Omar (58-1001, Hoda's): NETW 501 FF (regular), CSEN 102 FA, CSEN 201 never taken, MATH 101 and
// PHYS 101 passed, 8 completed hours, 2 failed courses
describe('Req 64: the assigned Advisor requests the removal of a mandatory course', () => {
  const reasons = (studentId, courseCode, who = 'hoda') =>
    get(`${REMOVALS}/students/${studentId}/courses/${encodeURIComponent(courseCode)}/reasons`, who);
  const applicableReasons = (res) => res.body.removalOptions.reasons.filter((r) => r.applicable).map((r) => r.reason);

  it('tells the form which reasons apply to a course and why', SLOW, async () => {
    // NETW 501: FF in the regular exam; Omar has 8 completed hours and NETW is not a CS course
    const netw = await reasons('58-1001', 'NETW 501');
    assertStatus(netw, 200);
    assert.deepEqual(Object.keys(netw.body), ['removalOptions']);
    assert.deepEqual(Object.keys(netw.body.removalOptions), ['courseCode', 'courseName', 'reasons', 'pairableCourses']);
    assert.deepEqual(applicableReasons(netw), ['first_makeup']);
    const [first, second, hours, pair] = netw.body.removalOptions.reasons;
    assert.match(first.explanation, /Latest attempt: FF in the regular exam/);
    assert.match(second.explanation, /but it is FF in the regular exam/);
    assert.match(hours.explanation, /this student has 8/);
    assert.match(pair.explanation, /NETW 501 is not one/);

    // CSEN 201: never taken, so no makeup; CSEN 102 (absent) and the CSEN 301 elective are the
    // other CS courses still to take (MATH 101 and PHYS 101 are passed)
    const csen = await reasons('58-1001', 'CSEN 201');
    assert.deepEqual(applicableReasons(csen), ['restricted_pair']);
    assert.deepEqual(csen.body.removalOptions.pairableCourses, [
      { courseCode: 'CSEN 102', courseName: 'Introduction to Computer Science' },
      { courseCode: 'CSEN 301', courseName: 'Elective Topics' },
    ]);
  });

  it('offers the reasons only to the assigned Advisor, for a mandatory course', SLOW, async () => {
    assertError(await reasons('58-1001', 'NETW 501', 'other'), 403, /assigned advisor/);
    assertError(await reasons('58-1001', 'NETW 501', 'coordinator'), 403);
    assertError(await reasons('58-1001', 'MATH 101'), 400, /not one of this student's mandatory courses/);
    assertError(await reasons('61-1004', 'MATH 101'), 404);
  });

  it('saves a first-makeup request for a failed regular exam and returns it', SLOW, async () => {
    const res = await post(
      { studentId: '58-1001', courseCode: 'NETW 501', reason: 'first_makeup', details: `  ${DETAILS}  ` },
      'hoda'
    );
    assertStatus(res, 201);
    assert.deepEqual(Object.keys(res.body), ['removalRequest']);
    const { id, submittedAt, updatedAt, requestedBy, student, ...rest } = res.body.removalRequest;
    assert.deepEqual(Object.keys(res.body.removalRequest).sort(), [...DETAIL_KEYS].sort());
    assert.deepEqual(rest, {
      courseCode: 'NETW 501',
      courseName: 'Computer Networks',
      creditHours: 4,
      reason: 'first_makeup',
      pairedCourseCode: null,
      status: 'Pending',
      details: DETAILS,
      responseNote: null,
      decidedBy: null,
      decidedAt: null,
    });
    assert.deepEqual(student, {
      id: String(world.users.omar._id),
      studentId: '58-1001',
      fullName: 'Omar Hassan',
      gucEmail: 'omar.hassan@student.guc.edu.eg',
      major: 'CSEN',
      currentSemester: 5,
    });
    assert.deepEqual(requestedBy, { id: String(world.users.advisor._id), ...HODA });
    assert.ok(id && submittedAt && updatedAt);
  });

  it('refuses a second pending request for the same course', SLOW, async () => {
    const res = await post(
      { studentId: '58-1001', courseCode: 'NETW 501', reason: 'first_makeup', details: DETAILS },
      'hoda'
    );
    assertError(res, 409, /already has a pending removal request/);
  });

  it('shows the pending request in the advising list (req 52)', SLOW, async () => {
    const res = await get('/api/advising/students?pendingType=mandatory_removal', 'hoda');
    assertStatus(res, 200);
    assert.deepEqual(res.body.students.map((s) => [s.studentId, s.pendingRequestTypes]), [
      ['58-1001', ['mandatory_removal']],
    ]);
  });

  it('refuses a makeup for an absence (FA) or a course never taken', SLOW, async () => {
    for (const courseCode of ['CSEN 102', 'CSEN 201']) {
      const res = await post({ studentId: '58-1001', courseCode, reason: 'first_makeup', details: DETAILS }, 'hoda');
      assertError(res, 400, /not eligible for a first makeup/);
    }
  });

  it('accepts a second makeup after a failed first makeup with one failed course', SLOW, async () => {
    const res = await post(
      { studentId: '58-2001', courseCode: 'PHYS 101', reason: 'second_makeup', details: DETAILS },
      'hoda'
    );
    assertStatus(res, 201);
    assert.equal(res.body.removalRequest.reason, 'second_makeup');
  });

  it('refuses a second makeup to a student with three failed courses, and a first makeup after one', SLOW, async () => {
    const second = await post(
      { studentId: '58-2002', courseCode: 'PHYS 101', reason: 'second_makeup', details: DETAILS },
      'hoda'
    );
    assertError(second, 400, /one or two failed courses \(this student has 3\)/);
    const first = await post(
      { studentId: '58-2002', courseCode: 'PHYS 101', reason: 'first_makeup', details: DETAILS },
      'hoda'
    );
    assertError(first, 400, /not eligible for a first makeup/);
  });

  it('accepts a deferral above 157 completed hours and refuses it below', SLOW, async () => {
    const ok = await post(
      { studentId: '58-2003', courseCode: 'CSEN 102', reason: 'over_157_hours', details: DETAILS },
      'hoda'
    );
    assertStatus(ok, 201);
    const refused = await post(
      { studentId: '58-1001', courseCode: 'CSEN 102', reason: 'over_157_hours', details: DETAILS },
      'hoda'
    );
    assertError(refused, 400, /more than 157 completed hours \(this student has 8\)/);
  });

  it('accepts a restricted CS pair with a course still to take, and keeps the paired course', SLOW, async () => {
    const res = await post(
      { studentId: '58-1001', courseCode: 'CSEN 102', reason: 'restricted_pair', pairedCourseCode: 'CSEN 201', details: DETAILS },
      'hoda'
    );
    assertStatus(res, 201);
    assert.equal(res.body.removalRequest.pairedCourseCode, 'CSEN 201');
  });

  it('refuses a restricted pair with a passed course, a non-CS course or no paired course', SLOW, async () => {
    const base = { studentId: '58-1001', courseCode: 'CSEN 201', reason: 'restricted_pair', details: DETAILS };
    assertError(await post({ ...base, pairedCourseCode: 'MATH 101' }, 'hoda'), 400, /not a course this student still has to take/);
    assertError(await post({ ...base, courseCode: 'NETW 501', pairedCourseCode: 'CSEN 201' }, 'hoda'), 409);
    assertError(await post({ ...base, pairedCourseCode: 'DMET 501' }, 'hoda'), 400, /only between CS, Math or Physics/);
    assertError(await post(base, 'hoda'), 400, /pairedCourseCode/);
  });

  it('drops a paired course sent with another reason', SLOW, async () => {
    // 58-2002 failed CSEN 102 in a regular exam: eligible for a first makeup
    const res = await post(
      { studentId: '58-2002', courseCode: 'CSEN 102', reason: 'first_makeup', pairedCourseCode: 'PHYS 101', details: DETAILS },
      'hoda'
    );
    assertStatus(res, 201);
    assert.equal(res.body.removalRequest.pairedCourseCode, null);
  });

  it('refuses a course that is not mandatory for the student', SLOW, async () => {
    const res = await post({ studentId: '58-1001', courseCode: 'MATH 101', reason: 'first_makeup', details: DETAILS }, 'hoda');
    assertError(res, 400, /MATH 101 is not one of this student's mandatory courses/);
  });

  it('lets the Advisor request a course again after a rejection, but not after an approval', SLOW, async () => {
    await MandatoryRemovalRequest.updateOne({ studentId: '58-2001', courseCode: 'PHYS 101' }, { status: 'Rejected' });
    const again = await post(
      { studentId: '58-2001', courseCode: 'PHYS 101', reason: 'second_makeup', details: DETAILS },
      'hoda'
    );
    assertStatus(again, 201);
    await MandatoryRemovalRequest.updateOne(
      { studentId: '58-2001', courseCode: 'PHYS 101', status: 'Pending' },
      { status: 'Approved' }
    );
    const approved = await post(
      { studentId: '58-2001', courseCode: 'PHYS 101', reason: 'second_makeup', details: DETAILS },
      'hoda'
    );
    assertError(approved, 409, /already been approved for removal/);
  });

  it("is for the student's assigned Advisor only", SLOW, async () => {
    const body = { studentId: '58-2002', courseCode: 'CSEN 201', reason: 'first_makeup', details: DETAILS };
    assertError(await post(body, 'other'), 403, /assigned advisor/);
    // Nour has no assigned advisor
    assertError(await post({ ...body, studentId: '58-1002', courseCode: 'MATH 101' }, 'hoda'), 403);
    for (const who of ['coordinator', 'administrator', 'omar']) assertError(await post(body, who), 403);
    assertError(await post(body), 401);
  });

  it('validates the body and answers 404 for an unknown, normal or deactivated student', SLOW, async () => {
    const body = { studentId: '58-1001', courseCode: 'CSEN 201', reason: 'first_makeup', details: DETAILS };
    assertError(await post({ ...body, details: 'too short' }, 'hoda'), 400, /details/);
    assertError(await post({ ...body, details: undefined }, 'hoda'), 400, /details/);
    assertError(await post({ ...body, reason: 'other' }, 'hoda'), 400, /reason/);
    assertError(await post({ ...body, studentId: 'abc' }, 'hoda'), 400, /studentId/);
    for (const studentId of ['99-9999', '61-1004', '58-1003']) {
      assertError(await post({ ...body, studentId }, 'hoda'), 404);
    }
  });
});

describe("Req 64: a student's removal requests on the Mandatory candidates tab", () => {
  it('lists them newest first, and tells only the assigned Advisor they may request more', SLOW, async () => {
    const hoda = await get(`${REMOVALS}/students/58-1001`, 'hoda');
    assertStatus(hoda, 200);
    assert.deepEqual(Object.keys(hoda.body), ['removalRequests', 'canRequest']);
    assert.equal(hoda.body.canRequest, true);
    assert.deepEqual(
      hoda.body.removalRequests.map((r) => [r.courseCode, r.reason, r.status]),
      [
        ['CSEN 102', 'restricted_pair', 'Pending'],
        ['NETW 501', 'first_makeup', 'Pending'],
      ]
    );
    // The tab also shows the Advisor's explanation and the Coordinator's note
    for (const row of hoda.body.removalRequests) assert.deepEqual(Object.keys(row).sort(), [...DETAIL_KEYS].sort());

    for (const who of ['other', 'coordinator']) {
      const res = await get(`${REMOVALS}/students/58-1001`, who);
      assertStatus(res, 200);
      assert.equal(res.body.canRequest, false);
      assert.equal(res.body.removalRequests.length, 2);
    }
    assertError(await get(`${REMOVALS}/students/58-1001`, 'omar'), 403);
    assertError(await get(`${REMOVALS}/students/58-1001`, 'administrator'), 403);
    assertError(await get(`${REMOVALS}/students/61-1004`, 'hoda'), 404);
  });
});

// Three requests with fixed dates, replacing the ones above:
//   A Omar NETW 501, Hoda, Pending,  10 Nov 2026 12:00 Cairo
//   B Omar CSEN 102, Hoda, Approved,  2 Nov 2026 00:30 Cairo (still 1 Nov in UTC)
//   C Nour DMET 501, other advisor, Rejected, 20 Oct 2026 11:00 Cairo
describe('Reqs 65-68: the Coordinator lists, searches, filters and opens removal requests', () => {
  const ids = {};
  let other;

  before(async () => {
    await MandatoryRemovalRequest.deleteMany({});
    const { users, courses } = world;
    other = users.otherAdvisor;
    const snapshot = (user) => ({ userId: user._id, name: user.fullName, email: user.gucEmail, role: 'advisor' });
    const request = (student, course, advisor, status, createdAt, extra = {}) => ({
      student: student._id,
      studentId: student.studentId,
      course: course._id,
      courseCode: course.code,
      courseName: course.name,
      creditHours: course.creditHours,
      reason: 'first_makeup',
      details: DETAILS,
      requestedBy: snapshot(advisor),
      status,
      createdAt: new Date(createdAt),
      updatedAt: new Date(createdAt),
      ...extra,
    });
    const { insertedIds } = await MandatoryRemovalRequest.collection.insertMany([
      request(users.omar, courses['NETW 501'], users.advisor, 'Pending', '2026-11-10T10:00:00Z'),
      request(users.omar, courses['CSEN 102'], users.advisor, 'Approved', '2026-11-01T22:30:00Z', {
        reason: 'restricted_pair',
        pairedCourseCode: 'CSEN 201',
      }),
      request(users.nour, courses['DMET 501'], other, 'Rejected', '2026-10-20T08:00:00Z', {
        responseNote: 'The regulations do not allow it.',
        decidedBy: { userId: users.coordinator._id, name: users.coordinator.fullName, email: users.coordinator.gucEmail, role: 'coordinator' },
        decidedAt: new Date('2026-10-21T08:00:00Z'),
      }),
    ]);
    [ids.A, ids.B, ids.C] = Object.values(insertedIds).map(String);
  }, VERY_SLOW);

  const list = (query = '', who = 'coordinator') => get(`${REMOVALS}${query}`, who);
  const listed = (res) => {
    assertStatus(res, 200);
    return res.body.removalRequests.map((r) => r.id);
  };

  it('req 65: lists every request newest first, with the agreed keys', SLOW, async () => {
    const res = await list();
    assert.deepEqual(Object.keys(res.body), ['removalRequests']);
    assert.deepEqual(listed(res), [ids.A, ids.B, ids.C]);
    for (const row of res.body.removalRequests) assert.deepEqual(Object.keys(row).sort(), [...ROW_KEYS].sort());
    assert.deepEqual(res.body.removalRequests[0], {
      id: ids.A,
      student: {
        id: String(world.users.omar._id),
        studentId: '58-1001',
        fullName: 'Omar Hassan',
        gucEmail: 'omar.hassan@student.guc.edu.eg',
      },
      courseCode: 'NETW 501',
      courseName: 'Computer Networks',
      creditHours: 4,
      reason: 'first_makeup',
      pairedCourseCode: null,
      requestedBy: { id: String(world.users.advisor._id), ...HODA },
      status: 'Pending',
      submittedAt: '2026-11-10T10:00:00.000Z',
    });
  });

  it('req 65: is for Coordinators only', SLOW, async () => {
    for (const who of ['hoda', 'administrator', 'omar']) assertError(await list('', who), 403);
    assertError(await list('', null), 401);
  });

  it("req 66: searches by student ID, course code, or the Advisor's name or email, partially and in any case", SLOW, async () => {
    assert.deepEqual(listed(await list('?search=58-1001')), [ids.A, ids.B]);
    assert.deepEqual(listed(await list('?search=netw')), [ids.A]);
    assert.deepEqual(listed(await list('?search=HODA')), [ids.A, ids.B]);
    assert.deepEqual(listed(await list(`?search=${encodeURIComponent(other.gucEmail.split('@')[0])}`)), [ids.C]);
    assert.deepEqual(listed(await list('?search=hoda.samir%40guc')), [ids.A, ids.B]);
    assert.deepEqual(listed(await list('?search=zzz')), []);
    assert.deepEqual(listed(await list('?search=%20%20')), [ids.A, ids.B, ids.C]);
    assert.deepEqual(listed(await list('?search=(')), []);
  });

  it('req 67: filters by Advisor, by status and by submission date in Cairo days', SLOW, async () => {
    assert.deepEqual(listed(await list(`?advisor=${world.users.advisor._id}`)), [ids.A, ids.B]);
    assert.deepEqual(listed(await list(`?advisor=${other._id}`)), [ids.C]);
    assert.deepEqual(listed(await list('?status=Rejected')), [ids.C]);
    assert.deepEqual(listed(await list('?status=Pending')), [ids.A]);
    // B was submitted at 00:30 on 2 Nov in Cairo, which is still 1 Nov in UTC
    assert.deepEqual(listed(await list('?from=2026-11-02')), [ids.A, ids.B]);
    assert.deepEqual(listed(await list('?to=2026-11-01')), [ids.C]);
    assert.deepEqual(listed(await list('?from=2026-11-10&to=2026-11-10')), [ids.A]);
    assert.deepEqual(listed(await list('?from=2026-10-01&to=2026-10-31')), [ids.C]);
  });

  it('req 67: combines the filters with each other and with the search', SLOW, async () => {
    assert.deepEqual(listed(await list(`?advisor=${world.users.advisor._id}&status=Approved`)), [ids.B]);
    assert.deepEqual(listed(await list('?search=hoda&from=2026-11-05')), [ids.A]);
    assert.deepEqual(listed(await list('?search=58-1002&status=Pending')), []);
  });

  it('req 67: refuses invalid filters', SLOW, async () => {
    assertError(await list('?from=2026-11-10&to=2026-11-01'), 400, /"from" must be on or before "to"/);
    assertError(await list('?from=2026-02-30'), 400, /YYYY-MM-DD/);
    assertError(await list('?to=10/11/2026'), 400, /YYYY-MM-DD/);
    assertError(await list('?status=Withdrawn'), 400, /status/);
    assertError(await list('?advisor=abc'), 400, /advisor/);
  });

  it("req 68: opens a request with the Advisor's explanation and the decision", SLOW, async () => {
    const res = await get(`${REMOVALS}/${ids.C}`, 'coordinator');
    assertStatus(res, 200);
    assert.deepEqual(Object.keys(res.body), ['removalRequest']);
    const request = res.body.removalRequest;
    assert.deepEqual(Object.keys(request).sort(), [...DETAIL_KEYS].sort());
    assert.deepEqual(request.student, {
      id: String(world.users.nour._id),
      studentId: '58-1002',
      fullName: 'Nour Adel',
      gucEmail: 'nour.adel@student.guc.edu.eg',
      major: 'DMET',
      currentSemester: 4,
    });
    assert.equal(request.details, DETAILS);
    assert.equal(request.status, 'Rejected');
    assert.equal(request.responseNote, 'The regulations do not allow it.');
    assert.deepEqual(request.decidedBy, {
      id: String(world.users.coordinator._id),
      fullName: world.users.coordinator.fullName,
      gucEmail: world.users.coordinator.gucEmail,
    });
    assert.equal(request.decidedAt, '2026-10-21T08:00:00.000Z');
  });

  it('req 68: is for Coordinators only, and answers 404 or 400 for a bad id', SLOW, async () => {
    assertError(await get(`${REMOVALS}/${ids.A}`, 'hoda'), 403);
    assertError(await get(`${REMOVALS}/${ids.A}`), 401);
    assertError(await get(`${REMOVALS}/${'0'.repeat(24)}`, 'coordinator'), 404, /Removal request not found/);
    assertError(await get(`${REMOVALS}/abc`, 'coordinator'), 400, /id/);
  });
});

// Continues from the requests above: A (Omar NETW 501) is Pending and B (Omar CSEN 102) Approved.
// D (Omar CSEN 201) is added as a second pending request to reject.
describe('Req 69: the Coordinator approves or rejects a removal request with a response note', () => {
  let A;
  let D;
  let draft;
  const decide =(id, body, who = 'coordinator') => as(api().patch(`${REMOVALS}/${id}/decision`).send(body), who);
  const mandatoryCodes = async () => {
    const res = await get('/api/advising/students/58-1001/mandatory-candidates', 'hoda');
    assertStatus(res, 200);
    return res.body.mandatoryCandidates.map((c) => c.courseCode);
  };
  const omarPending = async () => {
    const res = await get('/api/advising/students?search=58-1001', 'hoda');
    assertStatus(res, 200);
    return res.body.students[0].pendingRequestTypes;
  };
  const advisorSnapshot = () => ({
    userId: world.users.advisor._id,
    name: HODA.fullName,
    email: HODA.gucEmail,
    role: 'advisor',
  });

  before(async () => {
    A = String((await MandatoryRemovalRequest.findOne({ courseCode: 'NETW 501', status: 'Pending' }))._id);
    const { users, courses } = world;
    const { insertedId } = await MandatoryRemovalRequest.collection.insertOne({
      student: users.omar._id,
      studentId: '58-1001',
      course: courses['CSEN 201']._id,
      courseCode: 'CSEN 201',
      courseName: 'Data Structures',
      creditHours: 4,
      reason: 'restricted_pair',
      pairedCourseCode: 'CSEN 102',
      details: DETAILS,
      requestedBy: advisorSnapshot(),
      status: 'Pending',
      createdAt: new Date('2026-11-11T10:00:00Z'),
      updatedAt: new Date('2026-11-11T10:00:00Z'),
    });
    D = String(insertedId);

    // Omar's unprocessed draft (Team 4) holding both courses as mandatory ones
    draft = await Schedule.create({ student: users.omar._id, termId: world.closedTerm._id, studentType: 'advising', status: 'Draft' });
    for (const code of ['NETW 501', 'CSEN 201']) {
      await ScheduleCourse.create({
        scheduleId: draft._id,
        course: courses[code]._id,
        offering: courses[code]._id, // any id: no slots are assigned, so the offering is never read
        mandatory: true,
      });
    }
  }, VERY_SLOW);

  const draftCodes = async () => {
    const rows = await ScheduleCourse.find({ scheduleId: draft._id }).lean();
    const byId = new Map(Object.values(world.courses).map((c) => [String(c._id), c.code]));
    return rows.map((row) => byId.get(String(row.course))).sort();
  };

  it('an approved removal (B) already leaves the mandatory list', SLOW, async () => {
    assert.deepEqual(await mandatoryCodes(), ['CSEN 201', 'NETW 501']);
  });

  it('approval records the decision and removes the course from the mandatory list', SLOW, async () => {
    const res = await decide(A, { decision: 'Approved', responseNote: '  Entitled to a first makeup.  ' });
    assertStatus(res, 200);
    assert.deepEqual(Object.keys(res.body), ['removalRequest']);
    const request = res.body.removalRequest;
    assert.deepEqual(Object.keys(request).sort(), [...DETAIL_KEYS].sort());
    assert.equal(request.status, 'Approved');
    assert.equal(request.responseNote, 'Entitled to a first makeup.');
    assert.deepEqual(request.decidedBy, {
      id: String(world.users.coordinator._id),
      fullName: world.users.coordinator.fullName,
      gucEmail: world.users.coordinator.gucEmail,
    });
    assert.ok(Math.abs(Date.parse(request.decidedAt) - Date.now()) < 60_000);
    assert.deepEqual(await mandatoryCodes(), ['CSEN 201']);
    // Team 4's removeMandatoryCourse took it out of the unprocessed draft too
    assert.deepEqual(await draftCodes(), ['CSEN 201']);
    // D is still pending, so Omar still has a pending removal request
    assert.deepEqual(await omarPending(), ['mandatory_removal']);
  });

  it('a request is decided only once', SLOW, async () => {
    const res = await decide(A, { decision: 'Rejected', responseNote: 'Changed my mind.' });
    assertError(res, 409, /already been approved/);
    const stored = await get(`${REMOVALS}/${A}`, 'coordinator');
    assert.equal(stored.body.removalRequest.status, 'Approved');
    assert.equal(stored.body.removalRequest.responseNote, 'Entitled to a first makeup.');
  });

  it('rejection records the note and leaves the course mandatory', SLOW, async () => {
    const res = await decide(D, { decision: 'Rejected', responseNote: 'The courses are not a restricted pair.' });
    assertStatus(res, 200);
    assert.equal(res.body.removalRequest.status, 'Rejected');
    assert.equal(res.body.removalRequest.responseNote, 'The courses are not a restricted pair.');
    assert.deepEqual(await mandatoryCodes(), ['CSEN 201']);
    assert.deepEqual(await draftCodes(), ['CSEN 201']);
    assert.deepEqual(await omarPending(), []);
    assertError(await decide(D, { decision: 'Approved', responseNote: 'Now approved.' }), 409, /already been rejected/);
  });

  it("shows the decisions on the student's Mandatory candidates tab", SLOW, async () => {
    const res = await get(`${REMOVALS}/students/58-1001`, 'hoda');
    assertStatus(res, 200);
    assert.deepEqual(
      res.body.removalRequests.map((r) => [r.courseCode, r.status, r.responseNote]),
      [
        ['CSEN 201', 'Rejected', 'The courses are not a restricted pair.'],
        ['NETW 501', 'Approved', 'Entitled to a first makeup.'],
        ['CSEN 102', 'Approved', null],
      ]
    );
  });

  it('requires a decision and a response note', SLOW, async () => {
    const pending = String(
      (
        await MandatoryRemovalRequest.create({
          student: world.users.nour._id,
          studentId: '58-1002',
          course: world.courses['MATH 101']._id,
          courseCode: 'MATH 101',
          courseName: 'Mathematics I',
          creditHours: 4,
          reason: 'over_157_hours',
          details: DETAILS,
          requestedBy: advisorSnapshot(),
        })
      )._id
    );
    assertError(await decide(pending, { decision: 'Approved' }), 400, /responseNote/);
    assertError(await decide(pending, { decision: 'Approved', responseNote: '   ' }), 400, /responseNote/);
    assertError(await decide(pending, { decision: 'Approved', responseNote: 'x'.repeat(1001) }), 400, /responseNote/);
    assertError(await decide(pending, { decision: 'Withdrawn', responseNote: 'Fine.' }), 400, /decision/);
    assertError(await decide(pending, { responseNote: 'Fine.' }), 400, /decision/);
    const still = await get(`${REMOVALS}/${pending}`, 'coordinator');
    assert.equal(still.body.removalRequest.status, 'Pending');
  });

  it('is for Coordinators only, and answers 404 or 400 for a bad id', SLOW, async () => {
    const body = { decision: 'Approved', responseNote: 'Fine.' };
    for (const who of ['hoda', 'administrator', 'omar']) assertError(await decide(D, body, who), 403);
    assertError(await decide(D, body, null), 401);
    assertError(await decide('0'.repeat(24), body), 404, /Removal request not found/);
    assertError(await decide('abc', body), 400, /id/);
  });
});
