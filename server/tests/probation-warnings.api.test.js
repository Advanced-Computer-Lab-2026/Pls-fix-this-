// API tests for req 118: an advising student who stays on probation for two consecutive semesters
// gets one warning email at their GUC email. Run against Timeplex_test; Resend is mocked.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend, emailsTo, withResendReply, resendError, TEST_FROM_NOTIFY } from './helpers/emailFixtures.js';
import AcademicRecord from '../src/modules/academic-records/academic-records.model.js';
import ProbationWarning from '../src/modules/probation-warnings/probation-warnings.model.js';
import { runProbationWarnings } from '../src/modules/probation-warnings/probation-warnings.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/probation-warnings';

const users = {};
const tokens = {};

// A 4-hour course in one term. D (4.0) and D+ (3.7) are probation GPAs; B (2.0) is not.
let courseNumber = 0;
const take = (grade, season, academicYear) => {
  courseNumber += 1;
  return {
    course: new mongoose.Types.ObjectId(), courseCode: `CSEN ${100 + courseNumber}`, courseName: 'Course',
    creditHours: 4, grade, season, academicYear,
  };
};
const record = (student, ...entries) => AcademicRecord.create({ student: student._id, studentId: student.studentId, entries });

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator');
  users.administrator = await createUser('administrator');
  users.advisor = await createUser('advisor');
  const advising = (studentId, extra = {}) => createUser('student', { studentType: 'advising', studentId, ...extra });

  // Two probation semesters in a row -> warned
  users.omar = await advising('58-1001', { fullName: 'Omar Ali' });
  // Cumulative GPA: Winter 2024/2025 2.0, Spring 2024/2025 4.0, Winter 2025/2026 4.0
  await record(users.omar, take('B', 'Winter', '2024/2025'), take('F', 'Spring', '2024/2025'), take('F', 'Spring', '2024/2025'), take('D', 'Winter', '2025/2026'));
  // Only the latest semester on probation -> not yet
  users.sara = await advising('58-1002');
  // Winter 2025/2026 2.0, Spring 2025/2026 4.0
  await record(users.sara, take('B', 'Winter', '2025/2026'), take('F', 'Spring', '2025/2026'), take('F', 'Spring', '2025/2026'));
  // Two probation semesters, then left probation -> no
  users.ali = await advising('58-1003');
  await record(users.ali, take('D', 'Winter', '2024/2025'), take('D', 'Spring', '2024/2025'), take('A+', 'Winter', '2025/2026'), take('A+', 'Winter', '2025/2026'));
  // Deactivated account -> not checked
  users.gone = await advising('58-1004', { isActive: false });
  await record(users.gone, take('D', 'Winter', '2024/2025'), take('D', 'Spring', '2024/2025'));
  // Normal student -> not an advising student
  users.normal = await createUser('student', { studentId: '58-3001' });
  await record(users.normal, take('D', 'Winter', '2024/2025'), take('D', 'Spring', '2024/2025'));
  // Advising student without a record -> nothing to check
  users.noRecord = await advising('58-1005');

  for (const who of ['coordinator', 'administrator', 'advisor']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 118: probation warning email', () => {
  it('emails only the student with two probation semesters in a row', SLOW, async () => {
    const summary = await runProbationWarnings();
    assert.equal(summary.checked, 4); // the active advising students
    assert.deepEqual(summary.sent, [{ studentId: '58-1001', semesters: ['Spring 2024/2025', 'Winter 2025/2026'] }]);
    assert.deepEqual(summary.failed, []);

    const [mail] = emailsTo(users.omar.gucEmail);
    // Sent from the notification sender, never the one used for login codes
    assert.equal(mail.from, TEST_FROM_NOTIFY);
    assert.equal(mail.subject, 'Academic probation warning: two consecutive semesters');
    assert.match(mail.text, /^Dear Omar Ali,/);
    assert.match(mail.text, /2 consecutive semesters \(Spring 2024\/2025 and Winter 2025\/2026\)/);
    assert.match(mail.text, /may be exposed to termination from the university/);
    assert.deepEqual(mail.tags, [{ name: 'category', value: 'probation_warning' }]);
    for (const other of ['sara', 'ali', 'gone', 'normal', 'noRecord']) assert.deepEqual(emailsTo(users[other].gucEmail), []);

    const [warning] = await ProbationWarning.find({ student: users.omar._id }).lean();
    assert.equal(warning.sentTo, users.omar.gucEmail);
    assert.equal(warning.streakStart, 'Spring 2024/2025');
    assert.ok(warning.emailId);
  });

  it('never sends the same warning twice (the job runs every day)', SLOW, async () => {
    const summary = await runProbationWarnings();
    assert.deepEqual(summary.sent, []);
    assert.equal(emailsTo(users.omar.gucEmail).length, 1);
  });

  it('retries on the next run when the email could not be sent', SLOW, async () => {
    await AcademicRecord.updateOne({ student: users.sara._id }, { $push: { entries: take('D', 'Winter', '2026/2027') } });
    mock.method(console, 'error', () => {});

    const failed = await withResendReply(resendError(429, 'rate_limit_exceeded', 'Too many requests'), runProbationWarnings);
    assert.deepEqual(failed.sent, []);
    assert.equal(failed.failed.length, 1);
    assert.equal(failed.failed[0].studentId, '58-1002');
    assert.equal(await ProbationWarning.countDocuments({ student: users.sara._id }), 0);

    const retried = await runProbationWarnings();
    assert.deepEqual(retried.sent.map((s) => s.studentId), ['58-1002']);
  });

  it('warns again for a new streak after the student left probation', SLOW, async () => {
    await AcademicRecord.updateOne(
      { student: users.omar._id },
      // Spring 2025/2026: (64 + 5.6) / 24 = 2.9, off probation
      { $push: { entries: { $each: [take('A+', 'Spring', '2025/2026'), take('A+', 'Spring', '2025/2026')] } } }
    );
    assert.deepEqual((await runProbationWarnings()).sent, []); // left probation: nothing due
    await AcademicRecord.updateOne(
      { student: users.omar._id },
      // Winter 2026/2027: 149.6 / 40 = 3.74, Spring 2026/2027: 169.6 / 44 = 3.85, both probation
      { $push: { entries: { $each: [...Array.from({ length: 4 }, () => take('F', 'Winter', '2026/2027')), take('F', 'Spring', '2026/2027')] } } }
    );
    const summary = await runProbationWarnings();
    assert.deepEqual(summary.sent, [{ studentId: '58-1001', semesters: ['Winter 2026/2027', 'Spring 2026/2027'] }]);
    assert.equal(emailsTo(users.omar.gucEmail).length, 2);
  });
});

describe('req 118: staff run it now and see what was sent', () => {
  const as = (req, who) => (who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req);

  it('lets a Coordinator or Administrator run the check now', SLOW, async () => {
    for (const who of ['coordinator', 'administrator']) {
      const res = await as(api().post(`${URL}/run`), who);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.checked, 4);
      assert.deepEqual(res.body.data.sent, []); // everything due was sent already
    }
  });

  it('lists the warnings sent, newest first, searchable by student ID', SLOW, async () => {
    const res = await as(api().get(URL), 'coordinator');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((w) => [w.studentId, w.semesters.join(' + ')]), [
      ['58-1001', 'Winter 2026/2027 + Spring 2026/2027'],
      ['58-1002', 'Spring 2025/2026 + Winter 2026/2027'],
      ['58-1001', 'Spring 2024/2025 + Winter 2025/2026'],
    ]);
    assert.equal(res.body.data[0].fullName, 'Omar Ali');
    assert.equal(res.body.pagination.total, 3);
    const one = await as(api().get(`${URL}?studentId=58-1002`), 'coordinator');
    assert.equal(one.body.data.length, 1);
  });

  it('is only for Coordinators and Administrators', SLOW, async () => {
    assertError(await as(api().post(`${URL}/run`), 'advisor'), 403);
    assertError(await as(api().get(URL), 'advisor'), 403);
    assertError(await as(api().post(`${URL}/run`), null), 401);
    assertError(await as(api().get(`${URL}?limit=500`), 'coordinator'), 400);
  });
});
