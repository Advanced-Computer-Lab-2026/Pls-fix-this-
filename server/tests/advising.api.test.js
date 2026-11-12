// API tests for Team 5's advising workspace, run against Timeplex_test with Teams 3 and 4's real
// models: 50-53 (advising student list, search, filters, details) and 61 (mandatory-course candidates).
// Expected bodies are written out from the requirements, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, storedUser } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World, entry, registerInCourse } from './helpers/team5Fixtures.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const STUDENTS = '/api/advising/students';

const LIST_KEYS = [
  'id',
  'studentId',
  'fullName',
  'gucEmail',
  'major',
  'currentSemester',
  'academicStanding',
  'advisingReasons',
  'assignedAdvisor',
  'workflowStatus',
  'blockingStep',
  'lastUpdate',
  'pendingRequestTypes',
];
const DETAIL_KEYS = [...LIST_KEYS, 'faculty', 'gpa'];
const NEVER_SHOWN = ['password', '_id', 'advisorId', 'advisorHistory', 'isActive', 'role', '__v'];
const HODA = { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' };

let world;

const get = (path, who) => {
  const request = api().get(path);
  return who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request;
};

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

const studentIds = (res) => res.body.students.map((student) => student.studentId);
const codes = (res) => res.body.mandatoryCandidates.map((course) => course.courseCode);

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

describe('Req 50: an Advisor views the list of advising students', () => {
  it('lists every active advising student and nobody else, sorted by student ID', SLOW, async () => {
    const res = await get(STUDENTS, 'advisor');
    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['students']);
    assert.deepEqual(studentIds(res), ['58-1001', '58-1002']);
  });

  it('gives each student exactly the agreed keys and nothing private', SLOW, async () => {
    const res = await get(STUDENTS, 'advisor');
    assertOk(res);
    for (const student of res.body.students) {
      assert.deepEqual(Object.keys(student).sort(), [...LIST_KEYS].sort());
    }
    for (const key of NEVER_SHOWN) assert.ok(!allKeys(res.body).includes(key), `${key} leaked`);
  });

  it('shows the assigned advisor, and the workflow status derived from Team 4 schedules', SLOW, async () => {
    const res = await get(STUDENTS, 'advisor');
    assertOk(res);
    const [omar, nour] = res.body.students;
    const storedOmar = await storedUser(world.users.omar);

    assert.deepEqual(omar, {
      id: String(world.users.omar._id),
      studentId: '58-1001',
      fullName: 'Omar Hassan',
      gucEmail: 'omar.hassan@student.guc.edu.eg',
      major: 'CSEN',
      currentSemester: 5,
      academicStanding: 'probation',
      advisingReasons: ['probation'],
      assignedAdvisor: HODA,
      workflowStatus: 'Not Started',
      blockingStep: 'Advisor must create a draft schedule',
      lastUpdate: new Date(storedOmar.updatedAt).toISOString(),
      pendingRequestTypes: [],
    });
    // Nour has a Draft schedule and a pending extra-hours request: the request wins
    assert.equal(nour.assignedAdvisor, null);
    assert.equal(nour.workflowStatus, 'Pending Approval');
    assert.equal(nour.blockingStep, 'Coordinator must approve or reject the extra-hours request');
    assert.equal(nour.lastUpdate, world.nourExtraHoursAt.toISOString());
    assert.deepEqual(nour.pendingRequestTypes, ['extra_hours']);
  });

  it('is for Advisors only', SLOW, async () => {
    for (const who of ['coordinator', 'administrator', 'omar', 'laila']) {
      assertError(await get(STUDENTS, who), 403);
    }
    assertError(await get(STUDENTS), 401);
  });
});

describe('Req 51: an Advisor searches advising students by student ID, full name or GUC email', () => {
  const search = (text) => get(`${STUDENTS}?search=${encodeURIComponent(text)}`, 'advisor');

  it('matches part of a full name, ignoring case', SLOW, async () => {
    assert.deepEqual(studentIds(await search('oMa')), ['58-1001']);
    assert.deepEqual(studentIds(await search('adel')), ['58-1002']);
  });

  it('matches a whole or partial student ID', SLOW, async () => {
    assert.deepEqual(studentIds(await search('58-1002')), ['58-1002']);
    assert.deepEqual(studentIds(await search('58-10')), ['58-1001', '58-1002']);
  });

  it('matches a GUC email', SLOW, async () => {
    assert.deepEqual(studentIds(await search('omar.hassan@student')), ['58-1001']);
  });

  it('never returns a normal student, even on an exact match', SLOW, async () => {
    assert.deepEqual(studentIds(await search('Laila Mostafa')), []);
    assert.deepEqual(studentIds(await search('61-1004')), []);
  });

  it('treats regex characters as plain text', SLOW, async () => {
    const res = await search('58-1(');
    assertOk(res);
    assert.deepEqual(studentIds(res), []);
  });

  it('rejects a search longer than 100 characters', SLOW, async () => {
    assertError(await search('a'.repeat(101)), 400);
  });

  it('treats an empty or blank search as no search', SLOW, async () => {
    assert.deepEqual(studentIds(await search('')), ['58-1001', '58-1002']);
    assert.deepEqual(studentIds(await search('   ')), ['58-1001', '58-1002']);
  });
});

describe('Req 52: an Advisor filters advising students', () => {
  const filter = (query) => get(`${STUDENTS}?${query}`, 'advisor');

  it('filters by assigned Advisor', SLOW, async () => {
    assert.deepEqual(studentIds(await filter(`advisor=${world.users.advisor.id}`)), ['58-1001']);
    assert.deepEqual(studentIds(await filter(`advisor=${world.users.otherAdvisor.id}`)), []);
  });

  it("filters by the exact major, in any case, using Team 3's major names", SLOW, async () => {
    assert.deepEqual(studentIds(await filter('major=csen')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('major=Dmet')), ['58-1002']);
    assert.deepEqual(studentIds(await filter('major=C')), [], 'part of a major matched');
    assert.deepEqual(studentIds(await filter('major=CS')), [], 'the old major name matched');
  });

  it('filters by advising reason', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('reason=probation')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('reason=failed_courses')), ['58-1002']);
  });

  it('filters by the derived schedule status, using the shared status names', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('status=Not%20Started')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('status=Pending%20Approval')), ['58-1002']);
    assert.deepEqual(studentIds(await filter('status=Processed')), []);
  });

  it('accepts every advising status name', SLOW, async () => {
    const names = [
      'Not Started',
      'Draft',
      'Ready for Student Review',
      'Change Request Pending',
      'Pending Approval',
      'Awaiting Payment Choice',
      'Deferred to Next Installment',
      'Ready to Process',
      'Processed',
      'Reopened',
    ];
    for (const name of names) assertOk(await filter(`status=${encodeURIComponent(name)}`));
  });

  it('filters by pending-request type', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('pendingType=extra_hours')), ['58-1002']);
    assert.deepEqual(studentIds(await filter('pendingType=slot_change')), []);
  });

  it('accepts the Sprint 2 request types, which match nobody until those requests exist', SLOW, async () => {
    for (const type of ['mandatory_removal', 'exit_exam', 'graduation_plan']) {
      assert.deepEqual(studentIds(await filter(`pendingType=${type}`)), []);
    }
  });

  it('combines search and filters', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('search=58&major=CSEN&reason=probation')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('search=58&major=CSEN&reason=failed_courses')), []);
  });

  it('ignores query parameters it does not know', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('studentId=58-1002')), ['58-1001', '58-1002']);
  });

  it('rejects values that are not allowed, naming the parameter', SLOW, async () => {
    assertError(await filter('advisor=abc'), 400, /advisor/);
    assertError(await filter('reason=xyz'), 400, /reason/);
    assertError(await filter('status=draft'), 400, /status/);
    assertError(await filter('pendingType=xyz'), 400, /pendingType/);
    assertError(await filter('major=CSEN&major=DMET'), 400, /major/);
  });
});

describe("Req 53: an Advisor opens an advising student's details", () => {
  it('shows the list fields plus faculty and the GPA calculated from the record', SLOW, async () => {
    const res = await get(`${STUDENTS}/58-1001`, 'advisor');
    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['student']);
    assert.deepEqual(Object.keys(res.body.student).sort(), [...DETAIL_KEYS].sort());
    assert.equal(res.body.student.studentId, '58-1001');
    assert.equal(res.body.student.faculty, 'MET');
    assert.equal(res.body.student.gpa, 3.5, 'the stored 3.9 was shown instead of the calculated GPA');
    assert.deepEqual(res.body.student.assignedAdvisor, HODA);
  });

  it('shows a null GPA for a student with no grades yet', SLOW, async () => {
    const res = await get(`${STUDENTS}/58-1002`, 'advisor');
    assertOk(res);
    assert.equal(res.body.student.gpa, null);
    assert.equal(res.body.student.workflowStatus, 'Pending Approval');
  });

  it('answers 404 for a normal student or an unknown student ID', SLOW, async () => {
    assertError(await get(`${STUDENTS}/61-1004`, 'advisor'), 404, 'Advising student not found');
    assertError(await get(`${STUDENTS}/99-9999`, 'advisor'), 404, 'Advising student not found');
  });

  it('accepts only a university student ID', SLOW, async () => {
    assertError(await get(`${STUDENTS}/abc`, 'advisor'), 400, /studentId/);
    assertError(await get(`${STUDENTS}/${world.users.omar.id}`, 'advisor'), 400, /studentId/);
  });

  it('is for Advisors only', SLOW, async () => {
    assertError(await get(`${STUDENTS}/58-1001`, 'omar'), 403);
    assertError(await get(`${STUDENTS}/58-1001`, 'coordinator'), 403);
    assertError(await get(`${STUDENTS}/58-1001`), 401);
  });
});

describe('Req 61: mandatory-course candidates', () => {
  const candidates = (studentId, who) => get(`${STUDENTS}/${studentId}/mandatory-candidates`, who);

  it('lists failed, absent and never-taken earlier courses, and nothing else', SLOW, async () => {
    const res = await candidates('58-1001', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body, {
      mandatoryCandidates: [
        {
          courseCode: 'CSEN 102',
          courseName: 'Introduction to Computer Science',
          creditHours: 4,
          reason: 'unattended',
          lastAttempt: { academicYear: '2023/2024', season: 'Spring', attempt: 'Regular', grade: 'FA' },
        },
        {
          courseCode: 'CSEN 201',
          courseName: 'Data Structures',
          creditHours: 4,
          reason: 'unattended',
          lastAttempt: null,
        },
        {
          courseCode: 'NETW 501',
          courseName: 'Computer Networks',
          creditHours: 4,
          reason: 'failed',
          lastAttempt: { academicYear: '2024/2025', season: 'Winter', attempt: 'Regular', grade: 'FF' },
        },
      ],
    });
    // Not listed: PHYS 101 (passed in a makeup), MATH 101 (passed), DMET 501 (semester 5, not earlier),
    // CSEN 301 (an elective), GERM 101 (no semester), DMET 101 (DMET only), CSEN 199 (deleted)
  });

  it("lists every earlier core course of the student's own major when there is no record", SLOW, async () => {
    const res = await candidates('58-1002', 'advisor');
    assertOk(res);
    assert.deepEqual(
      res.body.mandatoryCandidates.map(({ courseCode, reason, lastAttempt }) => [courseCode, reason, lastAttempt]),
      [
        ['CSEN 102', 'unattended', null],
        ['CSEN 201', 'unattended', null],
        ['DMET 101', 'unattended', null],
        ['MATH 101', 'unattended', null],
        ['PHYS 101', 'unattended', null],
      ]
    );
  });

  it('never lists a deleted course, a course with no semester or an elective', SLOW, async () => {
    for (const studentId of ['58-1001', '58-1002']) {
      const listed = codes(await candidates(studentId, 'advisor'));
      for (const code of ['CSEN 199', 'GERM 101', 'CSEN 301']) assert.ok(!listed.includes(code), `${code} listed`);
    }
  });

  it('is open to Advisors and Coordinators only', SLOW, async () => {
    assertOk(await candidates('58-1001', 'coordinator'));
    assertError(await candidates('58-1001', 'omar'), 403);
    assertError(await candidates('58-1001', 'administrator'), 403);
    assertError(await candidates('58-1001'), 401);
  });

  it('answers 404 for a normal student and 400 for a malformed ID', SLOW, async () => {
    assertError(await candidates('61-1004', 'advisor'), 404);
    assertError(await candidates('abc', 'advisor'), 400, /studentId/);
  });
});

describe('Req 52: the advisors the Advisor filter can choose from', () => {
  it('lists every active advisor in the advising system, and their ids filter the list', SLOW, async () => {
    const res = await get('/api/advising/advisors', 'advisor');
    assertOk(res);
    const ids = res.body.advisors.map((advisor) => advisor.id).sort();
    assert.deepEqual(ids, [world.users.advisor.id, world.users.otherAdvisor.id].map(String).sort());
    const hoda = res.body.advisors.find((advisor) => advisor.id === String(world.users.advisor.id));
    assert.deepEqual(hoda, { id: String(world.users.advisor.id), ...HODA });
    assert.deepEqual(studentIds(await get(`${STUDENTS}?advisor=${hoda.id}`, 'advisor')), ['58-1001']);
  });

  // Coordinators use the same choices for the removal requests' Advisor filter (req 67)
  it('is for Advisors and Coordinators only', SLOW, async () => {
    assertError(await get('/api/advising/advisors'), 401);
    assertOk(await get('/api/advising/advisors', 'coordinator'));
    assertError(await get('/api/advising/advisors', 'administrator'), 403);
    assertError(await get('/api/advising/advisors', 'omar'), 403);
  });
});

describe('Req 59: advising reason, allowance, schedule status and bachelor eligibility', () => {
  const summary = (studentId, who) => get(`${STUDENTS}/${studentId}/summary`, who);
  const course = (courseCode, courseName) => ({ courseCode, courseName, creditHours: 4 });

  it('shows a probation student the reduced allowance with no increase, and why they are not eligible', SLOW, async () => {
    const res = await summary('58-1001', 'advisor');
    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['advisingSummary']);
    const { workflowStatus, blockingStep, ...rest } = res.body.advisingSummary;
    assert.deepEqual(rest, {
      studentId: '58-1001',
      fullName: 'Omar Hassan',
      advisingReasons: ['probation'],
      // Semester 5: 30 standard hours, 25% fewer on probation, rounded up
      allowance: {
        currentSemester: 5,
        academicStanding: 'probation',
        standardHours: 30,
        allowedHours: 23,
        canIncrease: false,
      },
      // NETW 501 FF counts as failed; CSEN 102 FA, CSEN 201 and DMET 501 (never taken) block eligibility
      bachelorEligibility: {
        eligible: false,
        failedCourses: [course('NETW 501', 'Computer Networks')],
        incompleteCourses: [
          course('CSEN 102', 'Introduction to Computer Science'),
          course('CSEN 201', 'Data Structures'),
          course('DMET 501', 'Introduction to Media Engineering'),
        ],
        missingEnglish: [],
      },
    });
    // The same calculated status the details page shows
    const details = await get(`${STUDENTS}/58-1001`, 'advisor');
    assert.equal(workflowStatus, details.body.student.workflowStatus);
    assert.equal(blockingStep, details.body.student.blockingStep);
  });

  it('gives a student in good standing the full allowance and the status of their pending request', SLOW, async () => {
    const res = await summary('58-1002', 'advisor');
    assertOk(res);
    const { allowance, workflowStatus, blockingStep, advisingReasons } = res.body.advisingSummary;
    assert.deepEqual(advisingReasons, ['failed_courses']);
    assert.deepEqual(allowance, {
      currentSemester: 4,
      academicStanding: 'good_standing',
      standardHours: 34,
      allowedHours: 34,
      canIncrease: true,
    });
    assert.equal(workflowStatus, 'Pending Approval');
    assert.equal(blockingStep, 'Coordinator must approve or reject the extra-hours request');
  });

  it('is open to Advisors, Coordinators and Administrators only', SLOW, async () => {
    const advisor = await summary('58-1001', 'advisor');
    for (const who of ['coordinator', 'administrator']) {
      const res = await summary('58-1001', who);
      assertOk(res);
      assert.deepEqual(res.body, advisor.body);
    }
    assertError(await summary('58-1001', 'omar'), 403);
    assertError(await summary('58-1001'), 401);
  });

  it('answers 404 for a normal, unknown or deactivated student and 400 for a malformed ID', SLOW, async () => {
    for (const studentId of ['61-1004', '99-9999', '58-1003']) assertError(await summary(studentId, 'advisor'), 404);
    assertError(await summary('abc', 'advisor'), 400, /studentId/);
  });
});

describe('Deactivated advising students', () => {
  it('never appear in the list, a search or a filter that matches them', SLOW, async () => {
    assert.deepEqual(studentIds(await get(`${STUDENTS}?search=Karim`, 'advisor')), []);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?search=58-1003`, 'advisor')), []);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?advisor=${world.users.advisor.id}`, 'advisor')), ['58-1001']);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?reason=probation`, 'advisor')), ['58-1001']);
  });

  it('cannot be opened, and have no mandatory candidates to show', SLOW, async () => {
    assertError(await get(`${STUDENTS}/58-1003`, 'advisor'), 404, 'Advising student not found');
    assertError(await get(`${STUDENTS}/58-1003/mandatory-candidates`, 'advisor'), 404);
  });
});

// These students are created last, so the exact lists asserted above stay as they are
describe('Edge cases with students added later', () => {
  const asCoordinator = (request) => request.set('Authorization', `Bearer ${world.tokens.coordinator}`);

  before(async () => {
    const { courses, term, users } = world;
    users.removableAdvisor = await createUser('advisor', {
      fullName: 'Tarek Removed',
      gucEmail: 'tarek.removed@guc.edu.eg',
      inAdvisingSystem: true,
    });
    users.reassigned = await createUser('student', {
      fullName: 'Salma Reassigned',
      studentId: '58-1005',
      studentType: 'advising',
      major: 'CSEN',
      currentSemester: 3,
    });
    // A five-digit ID in semester 1: no course can be an earlier one left untaken
    users.firstYear = await createUser('student', {
      fullName: 'Yara First Year',
      studentId: '64-12345',
      studentType: 'advising',
      major: 'CSEN',
      currentSemester: 1,
    });
    // Latest results: CSEN 102 F (being retaken this term), MATH 101 A- after two fails, PHYS 101 F twice.
    // Calculated GPA: (5.0 + 1.3 + 5.0) / 3 = 3.7666... shown as 3.77
    await AcademicRecord.create({
      student: users.firstYear._id,
      studentId: '64-12345',
      entries: [
        entry(courses['CSEN 102'], '2025/2026', 'Winter', 'F'),
        entry(courses['MATH 101'], '2025/2026', 'Winter', 'F'),
        entry(courses['MATH 101'], '2025/2026', 'Winter', 'F', 'First Makeup'),
        entry(courses['MATH 101'], '2025/2026', 'Winter', 'A-', 'Second Makeup'),
        entry(courses['PHYS 101'], '2025/2026', 'Winter', 'F'),
        entry(courses['PHYS 101'], '2025/2026', 'Winter', 'F', 'First Makeup'),
      ],
    });
    // Retaking CSEN 102: it is in her processed schedule of the running term
    await registerInCourse(users.firstYear, courses['CSEN 102'], term, users.administrator);
  }, VERY_SLOW);

  it("shows no advisor once the student's advisor is removed from the advising system", SLOW, async () => {
    const { users } = world;
    const byAdvisor = () => get(`${STUDENTS}?advisor=${users.removableAdvisor.id}`, 'advisor');

    const assigned = await asCoordinator(api().put(`/api/advisors/students/${users.reassigned.id}`)).send({
      advisorId: users.removableAdvisor.id,
    });
    assert.equal(assigned.status, 200, `assigning failed: ${assigned.text}`);
    assert.deepEqual(studentIds(await byAdvisor()), ['58-1005']);

    const removed = await asCoordinator(api().delete('/api/advisors?email=tarek.removed@guc.edu.eg'));
    assert.equal(removed.status, 200, `removing failed: ${removed.text}`);

    assert.deepEqual(studentIds(await byAdvisor()), []);
    const [student] = (await get(`${STUDENTS}?search=58-1005`, 'advisor')).body.students;
    assert.equal(student.assignedAdvisor, null);
  });

  it('accepts a five-digit student ID', SLOW, async () => {
    const res = await get(`${STUDENTS}/64-12345`, 'advisor');
    assertOk(res);
    assert.equal(res.body.student.studentId, '64-12345');
  });

  it('shows Processed once the student has a processed schedule', SLOW, async () => {
    const res = await get(`${STUDENTS}/64-12345`, 'advisor');
    assertOk(res);
    assert.equal(res.body.student.workflowStatus, 'Processed');
    assert.equal(res.body.student.blockingStep, 'None');
  });

  it('rounds the calculated GPA to two decimals', SLOW, async () => {
    const res = await get(`${STUDENTS}/64-12345`, 'advisor');
    assertOk(res);
    assert.equal(res.body.student.gpa, 3.77);
  });

  it('lists a course failed twice by its latest attempt, and skips one passed in a second makeup or being retaken', SLOW, async () => {
    const res = await get(`${STUDENTS}/64-12345/mandatory-candidates`, 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.mandatoryCandidates, [
      {
        courseCode: 'PHYS 101',
        courseName: 'Physics I',
        creditHours: 4,
        reason: 'failed',
        lastAttempt: { academicYear: '2025/2026', season: 'Winter', attempt: 'First Makeup', grade: 'F' },
      },
    ]);
  });
});
