// API tests for requirement 128, run against Timeplex_test: an Administrator imports courses from
// a CSV file. Every row is checked first; if any row has a problem nothing is imported and every
// problem comes back with its row number. Otherwise new codes are created, existing codes updated
// and deleted codes brought back, without duplicates. ?dryRun=true only checks.
//
// Existing courses, terms and offerings are saved through their models. Term dates are relative to today.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const DAY = 24 * 60 * 60 * 1000;

let admin; // user document, for createdBy
let adminToken;
let studentToken;

const HEADER = 'code,name,lectureHours,tutorialHours,labHours,courseType,faculty,recommendedFor,offeringSeasons,prerequisites';
const file = (...rows) => [HEADER, ...rows].join('\n');
const postImport = (csv, { dryRun = false, token = adminToken } = {}) =>
  api()
    .post(`/api/courses/import${dryRun ? '?dryRun=true' : ''}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ csv });

async function addCourse(code, overrides = {}) {
  assertTestDb();
  return Course.create({
    code,
    name: `${code} course`,
    lectureHours: 2,
    creditHours: 2,
    courseType: 'elective',
    faculty: 'MET',
    recommendedFor: [{ major: 'CSEN' }],
    offeringSeasons: ['Winter'],
    ...overrides,
  });
}

describe('POST /api/courses/import (req 128)', SLOW, () => {
  before(async () => {
    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    admin = await createUser('administrator');
    adminToken = (await login(admin)).accessToken;
    studentToken = (await login(await createUser('student'))).accessToken;
  });

  after(async () => {
    await dropTestDb();
  });

  it('is for administrators only and needs the file text', async () => {
    assertError(await api().post('/api/courses/import').send({ csv: HEADER }), 401);
    assertError(await postImport(HEADER, { token: studentToken }), 403);
    assertError(await postImport(''), 400, /csv/);
  });

  it('rejects a file whose header is wrong, or that has no rows', async () => {
    assertError(await postImport('code,name,lectures\nTST 1,x,2'), 400, /Missing column\(s\): courseType, faculty, recommendedFor, offeringSeasons, Unknown column\(s\): lectures/);
    assertError(await postImport(HEADER), 400, 'The file has no course rows');
  });

  it('returns every row\'s problems and imports nothing when any row is invalid', async () => {
    const before = await Course.countDocuments();
    const res = await postImport(
      file(
        'TST 300,Fine Course,2,0,0,elective,MET,CSEN,Winter,',
        'TST 301,Bad Type,2,0,0,lab,MET,CSEN,Winter,',
        'TST 302,No Hours,0,0,0,elective,MET,CSEN,Winter,',
        'TST 303,Missing Prereq,2,0,0,elective,MET,CSEN,Winter,TST 999'
      )
    );

    assert.equal(res.status, 400, res.text);
    assert.equal(res.body.valid, false);
    assert.equal(res.body.message, '3 row(s) have problems; nothing was imported');
    assert.deepEqual(res.body.errors.map((e) => [e.row, e.code]), [[3, 'TST 301'], [4, 'TST 302'], [5, 'TST 303']]);
    assert.match(res.body.errors[0].problems.join(), /courseType/);
    assert.deepEqual(res.body.errors[1].problems, ['A course needs at least one lecture, tutorial or lab hour']);
    assert.deepEqual(res.body.errors[2].problems, ['Unknown prerequisite(s): TST 999']);

    // The valid row wasn't imported either
    assert.equal(await Course.countDocuments(), before);
  });

  it('reports the same code twice, credit hours that don\'t add up, and prerequisite loops', async () => {
    await addCourse('TST 310', { prerequisites: [] });
    await addCourse('TST 311', { prerequisites: [(await Course.findOne({ code: 'TST 310' }))._id] });

    const res = await postImport(
      [
        `${HEADER},creditHours`,
        'TST 320,Twice A,2,0,0,elective,MET,CSEN,Winter,,2',
        'tst320,Twice B,2,0,0,elective,MET,CSEN,Winter,,2',
        'TST 321,Wrong Total,2,2,0,elective,MET,CSEN,Winter,,6',
        // TST 311 already needs TST 310, so TST 310 can't need TST 311
        'TST 310,Loop,2,0,0,elective,MET,CSEN,Winter,TST 311,2',
      ].join('\n')
    );

    assert.equal(res.status, 400, res.text);
    const problemsOf = (row) => res.body.errors.find((e) => e.row === row).problems;
    assert.deepEqual(problemsOf(2), ['TST 320 appears more than once in the file (rows 2, 3)']);
    assert.deepEqual(problemsOf(3), ['TST 320 appears more than once in the file (rows 2, 3)']);
    assert.deepEqual(problemsOf(4), ["creditHours 6 doesn't match lecture + tutorial + lab hours (4)"]);
    assert.deepEqual(problemsOf(5), ['Prerequisite loop: TST 310 -> TST 311 -> TST 310']);
  });

  it('dryRun says what would happen without saving anything', async () => {
    await addCourse('TST 330');
    await addCourse('TST 331', { deletedAt: new Date() });

    const res = await postImport(
      file(
        'TST 330,Updated,2,0,0,elective,MET,CSEN,Winter,',
        'TST 331,Back,2,0,0,elective,MET,CSEN,Winter,',
        'TST 332,New,2,0,0,elective,MET,CSEN,Winter,'
      ),
      { dryRun: true }
    );

    assert.equal(res.status, 200, res.text);
    const { preview, ...summary } = res.body;
    assert.deepEqual(summary, {
      valid: true,
      dryRun: true,
      created: ['TST 332'],
      updated: ['TST 330'],
      restored: ['TST 331'],
    });
    // every row as it will be saved, in file order, with what happens to it
    assert.deepEqual(preview.map((row) => [row.row, row.action, row.code, row.name, row.creditHours]), [
      [2, 'updated', 'TST 330', 'Updated', 2],
      [3, 'restored', 'TST 331', 'Back', 2],
      [4, 'created', 'TST 332', 'New', 2],
    ]);
    assert.equal((await Course.findOne({ code: 'TST 330' })).name, 'TST 330 course');
    assert.ok((await Course.findOne({ code: 'TST 331' })).deletedAt);
    assert.equal(await Course.exists({ code: 'TST 332' }), null);
  });

  it('creates new codes, updates existing ones and restores deleted ones, without duplicates', async () => {
    const existing = await addCourse('TST 340');
    const deleted = await addCourse('TST 341', { deletedAt: new Date() });

    const res = await postImport(
      file(
        // TST 343 needs TST 342, which comes later in the file: order doesn't matter
        'TST 343,"Second, Part II",2,2,0,core,MET,CSEN:2,Spring,TST 342',
        'TST 342,"First, Part I",2,2,2,core,MET,CSEN:1;DMET:1,Winter,',
        'tst340,Renamed,4,0,0,elective,MET,CSEN,Winter;Spring,TST 342',
        'TST 341,Brought Back,2,0,0,elective,MET,CSEN,Winter,'
      )
    );

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(
      { created: res.body.created, updated: res.body.updated, restored: res.body.restored },
      { created: ['TST 343', 'TST 342'], updated: ['TST 340'], restored: ['TST 341'] }
    );

    // New courses, with commas in their names and prerequisites linked by id
    const first = await Course.findOne({ code: 'TST 342' });
    const second = await Course.findOne({ code: 'TST 343' });
    assert.equal(first.name, 'First, Part I');
    assert.equal(first.creditHours, 6);
    assert.deepEqual(first.recommendedFor.map((r) => [r.major, r.semester]), [['CSEN', 1], ['DMET', 1]]);
    assert.deepEqual(second.prerequisites.map(String), [String(first._id)]);

    // Existing course updated in place (same id, no duplicate), credit hours recalculated
    const updated = await Course.find({ code: 'TST 340' });
    assert.equal(updated.length, 1);
    assert.equal(String(updated[0]._id), String(existing._id));
    assert.equal(updated[0].name, 'Renamed');
    assert.equal(updated[0].creditHours, 4);
    assert.deepEqual(updated[0].prerequisites.map(String), [String(first._id)]);

    // Deleted course brought back (same id)
    const restored = await Course.findById(deleted._id);
    assert.equal(restored.deletedAt, null);
    assert.equal(restored.name, 'Brought Back');
  });

  it('lists upcoming offerings that need adjusting when an import changes a course\'s hours', async () => {
    const course = await addCourse('TST 350');
    const start = new Date(Date.now() + 300 * DAY);
    const term = await AcademicTerm.create({
      academicYear: '2030/2031',
      season: 'Winter',
      startDate: start,
      endDate: new Date(Date.now() + 400 * DAY),
      teachingStartDate: start,
      teachingEndDate: new Date(Date.now() + 390 * DAY),
      registrationStartDate: start,
      registrationEndDate: start,
      advisingDeadline: start,
      swapDeadline: start,
    });
    const offering = await CourseOffering.create({
      course: course._id,
      term: term._id,
      eligibleGroups: [{ major: 'CSEN', semester: 1 }],
      createdBy: admin._id,
    });
    await Slot.create({
      offering: offering._id, term: term._id, course: course._id, type: 'Lecture', groupNumber: 1,
      day: 'Sat', startTime: '08:30', endTime: '10:00', room: 'H14', maxCapacity: 25,
    });

    // 4 lecture hours = 2 lectures a week, but the offering has 1
    const res = await postImport(file('TST 350,More Hours,4,0,0,elective,MET,CSEN,Winter,'));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.offeringsToAdjust.length, 1);
    assert.equal(res.body.offeringsToAdjust[0].code, 'TST 350');
    assert.equal(res.body.offeringsToAdjust[0].offerings[0].term, 'Winter 2030/2031');
  });
});
