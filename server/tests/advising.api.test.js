// API tests for Team 5's fully implemented requirements, run against Timeplex_test:
// 50-53 (advising student list, search, filters, details), 56 (transcript PDF),
// 58 (an advisor views a student's preferences) and 61 (mandatory-course candidates).
// Expected bodies are written out from the requirements, never built with the app's own functions.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  TEST_DB_NAME,
  assertTestDb,
  buildIndexes,
  clearTestDb,
  connectTestDb,
  dropTestDb,
} from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, login, storedUser } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import AcademicRecord, { getCourseModel } from '../src/modules/academic-records/academic-records.model.js';
import SchedulePreference, { getAcademicTermModel } from '../src/modules/schedule-preferences/schedule-preferences.model.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const STUDENTS = '/api/advising/students';

const LIST_KEYS = [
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
const NEVER_SHOWN = ['password', '_id', 'id', 'advisorId', 'advisorHistory', 'isActive', 'role', '__v'];

// The workflow status is derived from collections other teams have not built yet, found by model name.
// These stand-ins exist only in this test file's process.
function standIn(name, fields) {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema(
    { student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, ...fields },
    { timestamps: true }
  );
  return mongoose.model(name, schema);
}
const Schedule = standIn('Schedule', { status: String });
const ExtraHoursRequest = standIn('ExtraHoursRequest', {
  decision: String,
  settlementOption: String,
  settlementStatus: String,
});

// Inserted through the driver so a test decides the timestamps
async function addRow(Model, owner, fields, at = new Date()) {
  assertTestDb();
  await Model.collection.insertOne({ student: owner._id, ...fields, createdAt: at, updatedAt: at });
}

const users = {};
const tokens = {};
const courses = {};
let term;
// Nour's newest workflow row, a minute in the future so it is the newest timestamp she has
const nourExtraHoursAt = new Date(Date.now() + 60_000);

const get = (path, who) => {
  const request = api().get(path);
  return who ? request.set('Authorization', `Bearer ${tokens[who]}`) : request;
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

const studentIds = (res) => res.body.students.map((student) => student.studentId);

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  // Registered before the indexes are built, so their collections exist in Timeplex_test
  const Course = getCourseModel();
  const AcademicTerm = getAcademicTermModel();
  await buildIndexes();

  users.advisor = await createUser('advisor', {
    fullName: 'Hoda Samir',
    gucEmail: 'hoda.samir@guc.edu.eg',
    inAdvisingSystem: true,
  });
  users.otherAdvisor = await createUser('advisor', { inAdvisingSystem: true });
  users.coordinator = await createUser('coordinator');
  users.administrator = await createUser('administrator');
  users.omar = await createUser('student', {
    fullName: 'Omar Hassan',
    gucEmail: 'omar.hassan@student.guc.edu.eg',
    studentId: '58-1001',
    studentType: 'advising',
    major: 'CS',
    currentSemester: 5,
    gpa: 3.9, // stored on purpose: req 53 must show the GPA calculated from the transcript instead
    academicStanding: 'probation',
    advisingReasons: ['probation'],
    advisorId: users.advisor._id,
  });
  users.nour = await createUser('student', {
    fullName: 'Nour Adel',
    gucEmail: 'nour.adel@student.guc.edu.eg',
    studentId: '58-1002',
    studentType: 'advising',
    major: 'DMET',
    currentSemester: 4,
    academicStanding: 'good_standing',
    advisingReasons: ['failed_courses'],
  });
  // Deactivated: must never appear in the list or open, though it matches several filters
  users.deactivated = await createUser('student', {
    fullName: 'Karim Deactivated',
    studentId: '58-1003',
    studentType: 'advising',
    major: 'CS',
    academicStanding: 'probation',
    advisingReasons: ['probation'],
    advisorId: users.advisor._id,
    isActive: false,
  });
  users.laila = await createUser('student', {
    fullName: 'Laila Mostafa',
    gucEmail: 'laila.mostafa@student.guc.edu.eg',
    studentId: '61-1004',
    studentType: 'normal',
    major: 'CS',
  });

  // The catalogue of both majors, plus a course of another major that must never appear
  const course = (code, name, recommendedSemester, extra = {}) =>
    Course.create({
      code,
      name,
      creditHours: 4,
      season: 'Winter',
      majors: ['CS', 'DMET'],
      recommendedSemester,
      courseType: 'core',
      prerequisites: [],
      ...extra,
    });
  courses.MATH101 = await course('MATH101', 'Mathematics I', 1);
  courses.PHYS101 = await course('PHYS101', 'Physics I', 1);
  courses.CSEN102 = await course('CSEN102', 'Introduction to Computer Science', 1);
  courses.CSEN201 = await course('CSEN201', 'Data Structures', 2);
  courses.CSEN301 = await course('CSEN301', 'Elective Topics', 3, { courseType: 'elective' });
  courses.DMET501 = await course('DMET501', 'Introduction to Media Engineering', 5);
  courses.NETW501 = await course('NETW501', 'Computer Networks', 5);
  courses.ARCH100 = await course('ARCH100', 'Other major', 1, { majors: ['ARCH'] });
  // No recommended semester: it can never count as an earlier course left untaken
  courses.MISC100 = await course('MISC100', 'No semester given', undefined);

  const snapshot = (code) => ({
    course: courses[code]._id,
    courseCode: code,
    courseName: courses[code].name,
    creditHours: 4,
  });
  const entry = (code, academicYear, season, grade, attempt = 'Regular') => ({
    ...snapshot(code),
    academicYear,
    season,
    grade,
    attempt,
  });
  // Omar's latest results: MATH101 A (1.0), PHYS101 C after a failed first try (3.0),
  // CSEN102 FA (5.0), NETW501 FF (5.0). Calculated GPA: 14 / 4 = 3.5.
  await AcademicRecord.create({
    student: users.omar._id,
    studentId: '58-1001',
    entries: [
      entry('MATH101', '2023-2024', 'Winter', 'A'),
      entry('PHYS101', '2023-2024', 'Winter', 'F'),
      entry('PHYS101', '2023-2024', 'Winter', 'C', 'First Makeup'),
      entry('CSEN102', '2023-2024', 'Spring', 'FA'),
      entry('NETW501', '2024-2025', 'Winter', 'FF'),
    ],
    currentCourses: [{ ...snapshot('DMET501'), academicYear: '2025-2026', season: 'Winter' }],
  });
  // Nour has no academic record at all

  // Workflow data: Nour has a draft and a pending extra-hours request; Omar has nothing yet
  await addRow(Schedule, users.nour, { status: 'Draft' }, new Date(Date.now() - 60_000));
  await addRow(ExtraHoursRequest, users.nour, { decision: 'Pending' }, nourExtraHoursAt);

  term = await AcademicTerm.create({
    academicYear: '2026/2027',
    season: 'Winter',
    advisingDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  await SchedulePreference.create({
    student: users.omar._id,
    studentId: '58-1001',
    term: term._id,
    preferredDays: [{ day: 'Sunday', priority: 1 }],
    note: 'Mornings please',
  });

  for (const who of ['advisor', 'otherAdvisor', 'coordinator', 'administrator', 'omar', 'nour', 'laila']) {
    tokens[who] = (await login(users[who])).accessToken;
  }
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('Req 50: an Advisor views the list of advising students', () => {
  it('lists every advising student and nobody else, sorted by student ID', SLOW, async () => {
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

  it('shows the assigned advisor, the derived workflow status, blocking step and last update', SLOW, async () => {
    const res = await get(STUDENTS, 'advisor');
    assertOk(res);
    const [omar, nour] = res.body.students;
    const storedOmar = await storedUser(users.omar);

    assert.deepEqual(omar, {
      studentId: '58-1001',
      fullName: 'Omar Hassan',
      gucEmail: 'omar.hassan@student.guc.edu.eg',
      major: 'CS',
      currentSemester: 5,
      academicStanding: 'probation',
      advisingReasons: ['probation'],
      assignedAdvisor: { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' },
      workflowStatus: 'Not Started',
      blockingStep: 'Advisor must create a draft schedule',
      lastUpdate: new Date(storedOmar.updatedAt).toISOString(),
      pendingRequestTypes: [],
    });
    assert.equal(nour.assignedAdvisor, null);
    assert.equal(nour.workflowStatus, 'Pending Approval');
    assert.equal(nour.blockingStep, 'Coordinator must approve or reject the extra-hours request');
    assert.equal(nour.lastUpdate, nourExtraHoursAt.toISOString());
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
    assert.deepEqual(studentIds(await filter(`advisor=${users.advisor.id}`)), ['58-1001']);
    assert.deepEqual(studentIds(await filter(`advisor=${users.otherAdvisor.id}`)), []);
  });

  it('filters by the exact major, in any case', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('major=cs')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('major=Dmet')), ['58-1002']);
    assert.deepEqual(studentIds(await filter('major=C')), [], 'part of a major matched');
  });

  it('filters by major and by advising reason', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('major=DMET')), ['58-1002']);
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

  it('ignores query parameters it does not know', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('studentId=58-1002')), ['58-1001', '58-1002']);
  });

  it('combines search and filters', SLOW, async () => {
    assert.deepEqual(studentIds(await filter('search=58&major=CS&reason=probation')), ['58-1001']);
    assert.deepEqual(studentIds(await filter('search=58&major=CS&reason=failed_courses')), []);
  });

  it('rejects values that are not allowed, naming the parameter', SLOW, async () => {
    assertError(await filter('advisor=abc'), 400, /advisor/);
    assertError(await filter('reason=xyz'), 400, /reason/);
    assertError(await filter('status=draft'), 400, /status/);
    assertError(await filter('pendingType=xyz'), 400, /pendingType/);
    assertError(await filter('major=CS&major=DMET'), 400, /major/);
  });
});

describe('Req 53: an Advisor opens an advising student\'s details', () => {
  it('shows the list fields plus faculty and the GPA calculated from the transcript', SLOW, async () => {
    const res = await get(`${STUDENTS}/58-1001`, 'advisor');
    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['student']);
    assert.deepEqual(Object.keys(res.body.student).sort(), [...DETAIL_KEYS].sort());
    assert.equal(res.body.student.studentId, '58-1001');
    assert.equal(res.body.student.faculty, 'MET');
    assert.equal(res.body.student.gpa, 3.5, 'the stored 3.9 was shown instead of the calculated GPA');
    assert.deepEqual(res.body.student.assignedAdvisor, { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' });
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
    assertError(await get(`${STUDENTS}/${users.omar.id}`, 'advisor'), 400, /studentId/);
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
          courseCode: 'CSEN102',
          courseName: 'Introduction to Computer Science',
          creditHours: 4,
          reason: 'unattended',
          lastAttempt: { academicYear: '2023-2024', season: 'Spring', attempt: 'Regular', grade: 'FA' },
        },
        {
          courseCode: 'CSEN201',
          courseName: 'Data Structures',
          creditHours: 4,
          reason: 'unattended',
          lastAttempt: null,
        },
        {
          courseCode: 'NETW501',
          courseName: 'Computer Networks',
          creditHours: 4,
          reason: 'failed',
          lastAttempt: { academicYear: '2024-2025', season: 'Winter', attempt: 'Regular', grade: 'FF' },
        },
      ],
    });
    // Not listed: PHYS101 (passed in a makeup), MATH101 (passed), DMET501 (registered now),
    // CSEN301 (an elective), ARCH100 (another major)
  });

  it('lists every earlier core course of a student with no record', SLOW, async () => {
    const res = await candidates('58-1002', 'advisor');
    assertOk(res);
    assert.deepEqual(
      res.body.mandatoryCandidates.map(({ courseCode, reason, lastAttempt }) => [courseCode, reason, lastAttempt]),
      [
        ['CSEN102', 'unattended', null],
        ['CSEN201', 'unattended', null],
        ['MATH101', 'unattended', null],
        ['PHYS101', 'unattended', null],
      ]
    );
  });

  it('never lists a catalogue course that has no recommended semester', SLOW, async () => {
    const res = await candidates('58-1002', 'advisor');
    assertOk(res);
    assert.ok(!res.body.mandatoryCandidates.some((course) => course.courseCode === 'MISC100'));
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

describe('Req 56: download the displayed transcript as a PDF', () => {
  const pdf = (studentId, year, who) =>
    get(`/api/academic-records/${studentId}/transcript/pdf?year=${year}`, who).buffer(true).parse(binary);

  it('sends a PDF attachment to an Advisor', SLOW, async () => {
    const res = await pdf('58-1001', '2023-2024', 'advisor');
    assertOk(res);
    assert.match(res.headers['content-type'], /^application\/pdf/);
    assert.equal(res.headers['content-disposition'], 'attachment; filename="transcript-58-1001-2023-2024.pdf"');
    assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
  });

  it('sends the student their own transcript, and to a Coordinator', SLOW, async () => {
    assertOk(await pdf('58-1001', '2023-2024', 'omar'));
    assertOk(await pdf('58-1001', '2023-2024', 'coordinator'));
  });

  it('refuses another student, a normal student and an Administrator', SLOW, async () => {
    assert.equal((await pdf('58-1001', '2023-2024', 'nour')).status, 403);
    assert.equal((await pdf('58-1001', '2023-2024', 'laila')).status, 403);
    assert.equal((await pdf('58-1001', '2023-2024', 'administrator')).status, 403);
  });

  it('answers with JSON errors, not a PDF, for a year not attended or a malformed year', SLOW, async () => {
    assertError(await get('/api/academic-records/58-1001/transcript/pdf?year=2019-2020', 'advisor'), 404);
    assertError(await get('/api/academic-records/58-1001/transcript/pdf?year=2023', 'advisor'), 400);
  });
});

describe("Req 58: an Advisor or Coordinator views a student's scheduling preferences", () => {
  const preferences = (studentId, termId, who) =>
    get(`/api/schedule-preferences/students/${studentId}/terms/${termId}`, who);

  it('shows the submitted preferences to any Advisor, with the student summary', SLOW, async () => {
    // otherAdvisor is not Omar's advisor: any Advisor may view them
    const res = await preferences('58-1001', term.id, 'otherAdvisor');
    assertOk(res);
    assert.equal(res.body.student.studentId, '58-1001');
    assert.deepEqual(res.body.student.assignedAdvisor, { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' });
    assert.equal(res.body.preferences.preferredDays[0].day, 'Sunday');
    assert.equal(res.body.preferences.note, 'Mornings please');
    assert.equal(res.body.message, null);
    assert.match(res.body.disclaimer, /not guaranteed/);
  });

  it('shows a Coordinator the same preferences', SLOW, async () => {
    const res = await preferences('58-1001', term.id, 'coordinator');
    assertOk(res);
    assert.equal(res.body.preferences.note, 'Mornings please');
  });

  it('says so when the student submitted nothing for the term', SLOW, async () => {
    const res = await preferences('58-1002', term.id, 'advisor');
    assertOk(res);
    assert.equal(res.body.preferences, null);
    assert.equal(res.body.message, 'No preferences submitted for this term; a schedule can still be created.');
  });

  it('refuses students and normal-student records', SLOW, async () => {
    assertError(await preferences('58-1001', term.id, 'omar'), 403);
    assertError(await preferences('61-1004', term.id, 'advisor'), 403);
  });

  it('answers 400 for a malformed term and 404 for an unknown one', SLOW, async () => {
    assertError(await preferences('58-1001', 'abc', 'advisor'), 400);
    assertError(await preferences('58-1001', new mongoose.Types.ObjectId().toString(), 'advisor'), 404);
  });
});

describe('Deactivated advising students', () => {
  it('never appear in the list, a search or a filter that matches them', SLOW, async () => {
    assert.deepEqual(studentIds(await get(STUDENTS, 'advisor')), ['58-1001', '58-1002']);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?search=Karim`, 'advisor')), []);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?search=58-1003`, 'advisor')), []);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?advisor=${users.advisor.id}`, 'advisor')), ['58-1001']);
    assert.deepEqual(studentIds(await get(`${STUDENTS}?reason=probation`, 'advisor')), ['58-1001']);
  });

  it('cannot be opened, and have no mandatory candidates to show', SLOW, async () => {
    assertError(await get(`${STUDENTS}/58-1003`, 'advisor'), 404, 'Advising student not found');
    assertError(await get(`${STUDENTS}/58-1003/mandatory-candidates`, 'advisor'), 404);
  });
});

// These students are created last, so the exact lists asserted above stay as they are
describe('Edge cases with students added later', () => {
  const asCoordinator = (request) => request.set('Authorization', `Bearer ${tokens.coordinator}`);

  before(async () => {
    users.removableAdvisor = await createUser('advisor', {
      fullName: 'Tarek Removed',
      gucEmail: 'tarek.removed@guc.edu.eg',
      inAdvisingSystem: true,
    });
    users.reassigned = await createUser('student', {
      fullName: 'Salma Reassigned',
      studentId: '58-1005',
      studentType: 'advising',
      major: 'CS',
      currentSemester: 3,
    });
    // A five-digit ID in semester 1: no course can be an earlier one left untaken
    users.firstYear = await createUser('student', {
      fullName: 'Yara First Year',
      studentId: '64-12345',
      studentType: 'advising',
      major: 'CS',
      currentSemester: 1,
    });

    const snapshot = (code) => ({ course: courses[code]._id, courseCode: code, courseName: courses[code].name, creditHours: 4 });
    const entry = (code, grade, attempt = 'Regular') => ({
      ...snapshot(code),
      academicYear: '2025-2026',
      season: 'Winter',
      grade,
      attempt,
    });
    // Latest results: CSEN102 F (being retaken now), MATH101 A- after two fails, PHYS101 F twice.
    // Calculated GPA: (5.0 + 1.3 + 5.0) / 3 = 3.7666... shown as 3.77
    await AcademicRecord.create({
      student: users.firstYear._id,
      studentId: '64-12345',
      entries: [
        entry('CSEN102', 'F'),
        entry('MATH101', 'F'),
        entry('MATH101', 'F', 'First Makeup'),
        entry('MATH101', 'A-', 'Second Makeup'),
        entry('PHYS101', 'F'),
        entry('PHYS101', 'F', 'First Makeup'),
      ],
      currentCourses: [{ ...snapshot('CSEN102'), academicYear: '2026-2027', season: 'Winter' }],
    });
  }, VERY_SLOW);

  it("shows no advisor once the student's advisor is removed from the advising system", SLOW, async () => {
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
        courseCode: 'PHYS101',
        courseName: 'Physics I',
        creditHours: 4,
        reason: 'failed',
        lastAttempt: { academicYear: '2025-2026', season: 'Winter', attempt: 'First Makeup', grade: 'F' },
      },
    ]);
  });
});
