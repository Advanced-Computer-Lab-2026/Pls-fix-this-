// API tests for Team 5's academic records, run against Timeplex_test with Teams 3 and 4's real models:
// 54 (academic history), 55 (transcript by academic year) and 56 (transcript PDF).
// Expected bodies are written out from the requirements, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Schedule } from '../src/modules/schedules/schedules.model.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World, entry, registerInCourse } from './helpers/team5Fixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const RECORDS = '/api/academic-records';
const YEAR_2023 = encodeURIComponent('2023/2024');

let world;

const get = (path, who) => {
  const request = api().get(path);
  return who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request;
};

// Reads a binary body (the transcript PDF) instead of letting supertest parse it
function binary(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  const { users, courses, term, closedTerm } = world;

  // Yara: retaking CSEN 102 in her processed schedule of the running term
  users.yara = await createUser('student', {
    fullName: 'Yara First Year',
    studentId: '64-12345',
    studentType: 'advising',
    major: 'CSEN',
    currentSemester: 1,
  });
  await AcademicRecord.create({
    student: users.yara._id,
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
  await registerInCourse(users.yara, courses['CSEN 102'], term, users.administrator);
  world.tokens.yara = (await login(users.yara)).accessToken;

  // Omar is processed for DMET 501 in the upcoming term only: that is not a current course
  await registerInCourse(users.omar, courses['DMET 501'], closedTerm, users.administrator);

  // Sami: one year with every season, stored out of order
  users.sami = await createUser('student', {
    fullName: 'Sami Seasons',
    studentId: '58-1006',
    studentType: 'advising',
    major: 'CSEN',
    currentSemester: 4,
  });
  await AcademicRecord.create({
    student: users.sami._id,
    studentId: '58-1006',
    entries: [
      entry(courses['NETW 501'], '2024/2025', 'Summer Round 2', 'B'),
      entry(courses['MATH 101'], '2024/2025', 'Winter', 'A'),
      entry(courses['CSEN 201'], '2024/2025', 'Summer Round 1', 'C'),
      entry(courses['PHYS 101'], '2024/2025', 'Spring', 'B+'),
    ],
  });
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe("Req 54: a student's academic history", () => {
  const history = (studentId, who) => get(`${RECORDS}/${studentId}/history`, who);

  it('treats a deactivated advising student as not found, in every records endpoint', SLOW, async () => {
    assertError(await history('58-1003', 'advisor'), 404, 'Student 58-1003 not found');
    assertError(await get(`${RECORDS}/58-1003/transcript/years`, 'coordinator'), 404);
    assertError(await get(`${RECORDS}/58-1003/transcript?year=2023%2F2024`, 'advisor'), 404);
    assertError(await get(`${RECORDS}/58-1003/transcript/pdf?year=2023%2F2024`, 'advisor'), 404);
  });

  it('marks each remaining course with its type, so electives can be told apart', SLOW, async () => {
    const res = await history('58-1001', 'advisor');
    assertOk(res);
    for (const course of res.body.remainingCourses) {
      assert.ok(['core', 'elective', 'huma'].includes(course.courseType), `${course.courseCode}: ${course.courseType}`);
    }
  });

  it('takes current courses from the processed schedule of the running term', SLOW, async () => {
    const res = await history('64-12345', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.currentCourses, [
      {
        courseCode: 'CSEN 102',
        courseName: 'Introduction to Computer Science',
        creditHours: 4,
        academicYear: '2026/2027',
        season: 'Winter',
      },
    ]);
  });

  it('shows completed courses by their latest attempt, with the calculated GPA and hours', SLOW, async () => {
    const res = await history('64-12345', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.completedCourses, [
      {
        courseCode: 'MATH 101',
        courseName: 'Mathematics I',
        creditHours: 4,
        season: 'Winter',
        attempt: 'Second Makeup',
        grade: 'A-',
        gradePoints: 1.3,
        passed: true,
      },
    ]);
    assert.equal(res.body.student.gpa, 3.77);
    assert.equal(res.body.student.completedHours, 4);
  });

  it("lists remaining courses from Team 3's catalogue for the student's own major", SLOW, async () => {
    const res = await history('64-12345', 'advisor');
    assertOk(res);
    // Not remaining: MATH 101 (passed), CSEN 102 (current), DMET 101 (DMET only), CSEN 199 (deleted)
    assert.deepEqual(
      res.body.remainingCourses.map((course) => course.courseCode),
      ['CSEN 201', 'CSEN 301', 'DMET 501', 'GERM 101', 'NETW 501', 'PHYS 101']
    );
    const dataStructures = res.body.remainingCourses.find((course) => course.courseCode === 'CSEN 201');
    assert.deepEqual(dataStructures, {
      courseCode: 'CSEN 201',
      courseName: 'Data Structures',
      creditHours: 4,
      courseType: 'core',
      recommendedSemester: 2,
      offeringSeasons: ['Winter', 'Spring'],
      prerequisites: [],
    });
    const german = res.body.remainingCourses.find((course) => course.courseCode === 'GERM 101');
    assert.equal(german.recommendedSemester, null);
  });

  it('counts no current course for a schedule in another term, or one that is only a draft', SLOW, async () => {
    const omar = await history('58-1001', 'advisor'); // processed in the upcoming term only
    assertOk(omar);
    assert.deepEqual(omar.body.currentCourses, []);
    assert.ok(omar.body.remainingCourses.some((course) => course.courseCode === 'DMET 501'));

    const nour = await history('58-1002', 'advisor'); // a Draft in the running term
    assertOk(nour);
    assert.deepEqual(nour.body.currentCourses, []);
  });

  it('keeps a failed course among the remaining ones', SLOW, async () => {
    const res = await history('58-1001', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.completedCourses.map((course) => course.courseCode), ['MATH 101', 'PHYS 101']);
    assert.equal(res.body.student.gpa, 3.5);
    assert.equal(res.body.student.completedHours, 8);
    assert.ok(res.body.remainingCourses.some((course) => course.courseCode === 'CSEN 102'), 'the FA course is missing');
  });

  it('shows the assigned advisor as assignedAdvisor', SLOW, async () => {
    const res = await history('58-1001', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.student.assignedAdvisor, { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' });
  });

  it('gives a student with no record empty lists and a null GPA', SLOW, async () => {
    const res = await history('58-1002', 'advisor');
    assertOk(res);
    assert.deepEqual(res.body.completedCourses, []);
    assert.equal(res.body.student.gpa, null);
    assert.equal(res.body.student.completedHours, 0);
  });

  it('lets a student see only their own history', SLOW, async () => {
    assertOk(await history('58-1001', 'omar'));
    assertError(await history('58-1001', 'nour'), 403);
    assertError(await history('61-1004', 'laila'), 403); // normal students have no academic record here
  });

  it('is open to Advisors and Coordinators, not Administrators', SLOW, async () => {
    assertOk(await history('58-1001', 'coordinator'));
    assertError(await history('58-1001', 'administrator'), 403);
    assertError(await history('58-1001'), 401);
  });

  it('answers 404 for an unknown student and 400 for a malformed ID', SLOW, async () => {
    assertError(await history('99-9999', 'advisor'), 404);
    assertError(await history('abc', 'advisor'), 400);
  });
});

describe('Req 55: select an attended academic year and view its transcript', () => {
  const transcript = (studentId, year, who) => get(`${RECORDS}/${studentId}/transcript?year=${year}`, who);

  it("lists the attended years in Team 3's format, oldest first", SLOW, async () => {
    const res = await get(`${RECORDS}/58-1001/transcript/years`, 'advisor');
    assertOk(res);
    assert.deepEqual(res.body, { years: ['2023/2024', '2024/2025'] });
  });

  it('shows the regular results by season, then the makeups, with year and cumulative figures', SLOW, async () => {
    const res = await transcript('58-1001', YEAR_2023, 'advisor');
    assertOk(res);
    assert.equal(res.body.academicYear, '2023/2024');
    assert.deepEqual(
      res.body.sections.map((section) => [section.title, section.courses.map((course) => `${course.courseCode} ${course.grade}`)]),
      [
        ['Winter', ['MATH 101 A', 'PHYS 101 F']],
        ['Spring', ['CSEN 102 FA']],
        ['First Makeup', ['PHYS 101 C']],
      ]
    );
    // Latest attempts of the year: A (1.0), C (3.0), FA (5.0)
    assert.equal(res.body.yearGpa, 3);
    assert.equal(res.body.cumulativeGpa, 3);
    assert.equal(res.body.cumulativeCompletedHours, 8);
  });

  it('counts every earlier year in the cumulative figures', SLOW, async () => {
    const res = await transcript('58-1001', encodeURIComponent('2024/2025'), 'advisor');
    assertOk(res);
    assert.equal(res.body.cumulativeGpa, 3.5);
    assert.equal(res.body.cumulativeCompletedHours, 8);
  });

  it("orders seasons the way Team 3's terms do, both summer rounds included", SLOW, async () => {
    const res = await transcript('58-1006', encodeURIComponent('2024/2025'), 'advisor');
    assertOk(res);
    assert.deepEqual(
      res.body.sections.map((section) => section.title),
      ['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2']
    );
  });

  it('answers 404 for a year not attended and 400 for the old or a malformed year format', SLOW, async () => {
    assertError(await transcript('58-1001', encodeURIComponent('2019/2020'), 'advisor'), 404);
    assertError(await transcript('58-1001', '2023-2024', 'advisor'), 400);
    assertError(await transcript('58-1001', encodeURIComponent('2023/2025'), 'advisor'), 400);
  });

  it('follows the same access rules as the history', SLOW, async () => {
    assertOk(await transcript('58-1001', YEAR_2023, 'omar'));
    assertError(await transcript('58-1001', YEAR_2023, 'nour'), 403);
    assertError(await transcript('58-1001', YEAR_2023, 'administrator'), 403);
  });
});

describe('Req 56: download the displayed transcript as a PDF', () => {
  const pdf = (studentId, year, who) =>
    get(`${RECORDS}/${studentId}/transcript/pdf?year=${year}`, who).buffer(true).parse(binary);

  it('sends a PDF attachment to an Advisor', SLOW, async () => {
    const res = await pdf('58-1001', YEAR_2023, 'advisor');
    assertOk(res);
    assert.match(res.headers['content-type'], /^application\/pdf/);
    assert.equal(res.headers['content-disposition'], 'attachment; filename="transcript-58-1001-2023-2024.pdf"');
    assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
  });

  it('sends the student their own transcript, and to a Coordinator', SLOW, async () => {
    assertOk(await pdf('58-1001', YEAR_2023, 'omar'));
    assertOk(await pdf('58-1001', YEAR_2023, 'coordinator'));
  });

  it('refuses another student, a normal student and an Administrator', SLOW, async () => {
    assert.equal((await pdf('58-1001', YEAR_2023, 'nour')).status, 403);
    assert.equal((await pdf('58-1001', YEAR_2023, 'laila')).status, 403);
    assert.equal((await pdf('58-1001', YEAR_2023, 'administrator')).status, 403);
  });

  it('answers with JSON errors, not a PDF, for a year not attended or a malformed year', SLOW, async () => {
    assertError(await get(`${RECORDS}/58-1001/transcript/pdf?year=${encodeURIComponent('2019/2020')}`, 'advisor'), 404);
    assertError(await get(`${RECORDS}/58-1001/transcript/pdf?year=2023`, 'advisor'), 400);
  });
});
