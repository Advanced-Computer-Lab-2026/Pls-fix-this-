// API tests for GET /api/activity-history (req 124: filter by action type and date range).
// Run against Timeplex_test. Entries are inserted directly with fixed dates; the writer
// logScheduleAction (called by Team 4's process/reopen actions) is tested separately below.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import ScheduleActivity from '../src/modules/activity-history/activity-history.model.js';
import { logScheduleAction } from '../src/modules/activity-history/activity-history.service.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const URL = '/api/activity-history';

const users = {};
const tokens = {};

const get = (query = '', who = 'coordinator') => {
  const req = api().get(`${URL}${query ? `?${query}` : ''}`);
  return who ? req.set('Authorization', `Bearer ${tokens[who]}`) : req;
};
const ids = (res) => res.body.data.map((row) => row.studentId);

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  users.coordinator = await createUser('coordinator', { fullName: 'Mona Coordinator' });
  users.administrator = await createUser('administrator');
  users.advisor = await createUser('advisor', { inAdvisingSystem: true });
  users.student = await createUser('student', { studentType: 'advising', studentId: '58-1001' });

  const staff = { userId: users.coordinator._id, name: 'Mona Coordinator', email: users.coordinator.gucEmail, role: 'coordinator' };
  const entry = (studentId, action, createdAt, reason) => ({
    student: users.student._id,
    studentId,
    schedule: new mongoose.Types.ObjectId(),
    scheduleVersion: 1,
    action,
    staff,
    ...(reason && { reason }),
    createdAt: new Date(createdAt),
  });
  // Raw insert so the fixed createdAt dates are kept
  await ScheduleActivity.collection.insertMany([
    entry('58-0001', 'processed', '2026-10-31T21:59:00Z'), // 31 Oct 23:59 Cairo
    entry('58-0002', 'processed', '2026-10-31T22:00:00Z'), //  1 Nov 00:00 Cairo
    entry('58-0003', 'reopened', '2026-11-05T10:00:00Z', 'Wrong group'),
    entry('58-0004', 'processed', '2026-11-08T21:59:00Z'), //  8 Nov 23:59 Cairo
    entry('58-0005', 'reopened', '2026-11-08T22:00:00Z', 'Clash'), // 9 Nov 00:00 Cairo
  ]);

  for (const who of ['coordinator', 'administrator', 'advisor']) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('req 124: filter the schedule activity history', () => {
  it('without filters lists every entry, newest first', SLOW, async () => {
    const res = await get();
    assertOk(res);
    assert.equal(res.body.success, true);
    assert.deepEqual(ids(res), ['58-0005', '58-0004', '58-0003', '58-0002', '58-0001']);
    assert.deepEqual(res.body.pagination, { page: 1, limit: 20, total: 5, totalPages: 1 });
  });

  it('shows the fields of each entry', SLOW, async () => {
    const row = (await get('action=reopened')).body.data.find((r) => r.studentId === '58-0003');
    assert.deepEqual(Object.keys(row).sort(), ['action', 'id', 'occurredAt', 'reopenReason', 'scheduleVersion', 'staff', 'studentId']);
    assert.deepEqual(row.staff, { fullName: 'Mona Coordinator', gucEmail: users.coordinator.gucEmail, role: 'coordinator' });
    assert.equal(row.reopenReason, 'Wrong group');
    assert.equal(row.occurredAt, '2026-11-05T10:00:00.000Z');
  });

  it('filters by action type', SLOW, async () => {
    assert.deepEqual(ids(await get('action=reopened')), ['58-0005', '58-0003']);
    assert.deepEqual(ids(await get('action=processed')), ['58-0004', '58-0002', '58-0001']);
  });

  it('filters by an inclusive range of Cairo days', SLOW, async () => {
    const res = await get('from=2026-11-01&to=2026-11-08');
    assertOk(res);
    assert.deepEqual(ids(res), ['58-0004', '58-0003', '58-0002']);
  });

  it('accepts an open-ended range and a single day', SLOW, async () => {
    assert.deepEqual(ids(await get('from=2026-11-09')), ['58-0005']);
    assert.deepEqual(ids(await get('to=2026-10-31')), ['58-0001']);
    assert.deepEqual(ids(await get('from=2026-11-05&to=2026-11-05')), ['58-0003']);
  });

  it('combines action type and date range', SLOW, async () => {
    assert.deepEqual(ids(await get('action=processed&from=2026-11-01&to=2026-11-08')), ['58-0004', '58-0002']);
  });

  it('returns an empty list when nothing matches', SLOW, async () => {
    const res = await get('action=reopened&from=2026-12-01');
    assertOk(res);
    assert.deepEqual(res.body.data, []);
    assert.equal(res.body.pagination.total, 0);
  });

  it('rejects an unknown action, a malformed or impossible date and a reversed range', SLOW, async () => {
    assertError(await get('action=deleted'), 400);
    assertError(await get('from=01-11-2026'), 400);
    assertError(await get('to=2026-02-30'), 400);
    assertError(await get('from=2026-11-08&to=2026-11-01'), 400, 'from must be on or before to');
  });

  it('is for Coordinators and Administrators only', SLOW, async () => {
    assertOk(await get('', 'administrator'));
    assertError(await get('', 'advisor'), 403);
    assertError(await get('', null), 401);
  });
});

describe('logScheduleAction (writer Team 4 calls on process / reopen)', () => {
  it('records the student ID, version and a staff snapshot', SLOW, async () => {
    const schedule = { _id: new mongoose.Types.ObjectId(), student: users.student._id, version: 3 };
    const staff = { id: users.coordinator._id, name: 'Mona Coordinator', email: users.coordinator.gucEmail, role: 'coordinator' };
    const entry = await logScheduleAction(schedule, 'reopened', staff, 'Student asked');
    assert.equal(entry.studentId, '58-1001');
    assert.equal(entry.scheduleVersion, 3);
    assert.equal(entry.staff.name, 'Mona Coordinator');
    assert.equal(entry.reason, 'Student asked');
  });

  it('requires a reason to record a reopening', SLOW, async () => {
    const schedule = { _id: new mongoose.Types.ObjectId(), student: users.student._id, version: 1 };
    const staff = { id: users.coordinator._id, name: 'Mona', email: users.coordinator.gucEmail, role: 'coordinator' };
    await assert.rejects(logScheduleAction(schedule, 'reopened', staff), { name: 'ValidationError' });
  });
});

describe('req 123: one student\'s history, from their advising details', () => {
  const student = (who, query = '') =>
    api().get(`${URL}/students/${who}${query ? `?${query}` : ''}`).set('Authorization', `Bearer ${tokens.coordinator}`);

  before(async () => {
    users.sara = await createUser('student', { studentType: 'advising', studentId: '58-2002', fullName: 'Sara' });
    users.normal = await createUser('student', { studentType: 'normal', studentId: '58-3003' });
    users.fresh = await createUser('student', { studentType: 'advising', studentId: '58-4004' });
    const staff = { id: users.coordinator._id, name: 'Mona Coordinator', email: users.coordinator.gucEmail, role: 'coordinator' };
    const schedule = { _id: new mongoose.Types.ObjectId(), student: users.sara._id, version: 1 };
    await logScheduleAction(schedule, 'processed', staff);
    await logScheduleAction({ ...schedule, version: 2 }, 'reopened', staff, 'Clash');
  }, VERY_SLOW);

  it('lists only that student\'s entries, newest first, with the student named', SLOW, async () => {
    const res = await student('58-2002');
    assertOk(res);
    assert.deepEqual(res.body.student, { id: String(users.sara._id), studentId: '58-2002', fullName: 'Sara' });
    assert.deepEqual(res.body.data.map((r) => [r.action, r.scheduleVersion, r.reopenReason]), [
      ['reopened', 2, 'Clash'],
      ['processed', 1, null],
    ]);
    assert.ok(res.body.data.every((r) => r.studentId === '58-2002'));
    assert.equal(res.body.pagination.total, 2);
  });

  it('applies the req 124 filters too', SLOW, async () => {
    const res = await student('58-2002', 'action=reopened');
    assert.deepEqual(res.body.data.map((r) => r.action), ['reopened']);
  });

  it('shows an empty history for an advising student with no entries yet', SLOW, async () => {
    const res = await student('58-4004');
    assertOk(res);
    assert.deepEqual(res.body.data, []);
  });

  it('answers 404 for an unknown or non-advising student and 400 for a malformed ID', SLOW, async () => {
    assertError(await student('99-9999'), 404, 'Advising student not found');
    assertError(await student('58-3003'), 404, 'Advising student not found');
    assertError(await student('abc'), 400);
  });

  it('is for Coordinators and Administrators only', SLOW, async () => {
    const res = await api().get(`${URL}/students/58-2002`).set('Authorization', `Bearer ${tokens.advisor}`);
    assertError(res, 403);
  });

  it('the global page shows every student\'s entries', SLOW, async () => {
    const res = await get('limit=100');
    const studentIds = new Set(res.body.data.map((r) => r.studentId));
    assert.ok(studentIds.has('58-2002') && studentIds.has('58-0001'));
  });
});

// Reads a binary body (a PDF or CSV) instead of letting supertest parse it
function binary(res, callback) {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

describe('req 125: search the history by student ID or staff name / GUC email', () => {
  before(async () => {
    const karim = { id: users.advisor._id, name: 'Karim Fathy', email: 'karim.fathy@guc.edu.eg', role: 'coordinator' };
    const schedule = { _id: new mongoose.Types.ObjectId(), student: users.sara._id, version: 3 };
    await logScheduleAction(schedule, 'reopened', karim, 'Exam clash');
  }, VERY_SLOW);

  it('matches part of a student ID', SLOW, async () => {
    assert.deepEqual(ids(await get('search=58-000')).sort(), ['58-0001', '58-0002', '58-0003', '58-0004', '58-0005']);
  });

  it('matches a staff member\'s full name, ignoring case', SLOW, async () => {
    const res = await get('search=karim fathy');
    assertOk(res);
    assert.deepEqual(res.body.data.map((r) => [r.staff.fullName, r.reopenReason]), [['Karim Fathy', 'Exam clash']]);
  });

  it('matches part of a staff member\'s GUC email', SLOW, async () => {
    assert.deepEqual((await get('search=karim.fathy@')).body.data.map((r) => r.staff.fullName), ['Karim Fathy']);
  });

  it('combines with the req 124 filters and works on one student\'s history', SLOW, async () => {
    assert.deepEqual(ids(await get('search=Mona&action=reopened&from=2026-11-01&to=2026-11-07')), ['58-0003']);
    const res = await api().get(`${URL}/students/58-2002?search=Karim`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assert.equal(res.body.data.length, 1);
  });

  it('treats regex characters as plain text and an empty search as no search', SLOW, async () => {
    assert.deepEqual((await get('search=.*')).body.data, []);
    const all = await get('limit=100');
    assert.equal((await get('search=&limit=100')).body.pagination.total, all.body.pagination.total);
  });

  it('rejects a search longer than 100 characters', SLOW, async () => {
    assertError(await get(`search=${'a'.repeat(101)}`), 400);
  });
});

describe('req 126: export the displayed history', () => {
  const download = (path, who = 'coordinator') =>
    api().get(`${URL}${path}`).set('Authorization', `Bearer ${tokens[who]}`).buffer(true).parse(binary);

  it('exports a PDF by default', SLOW, async () => {
    const res = await download('/export');
    assertOk(res);
    assert.match(res.headers['content-type'], /^application\/pdf/);
    assert.match(res.headers['content-disposition'], /^attachment; filename="schedule-activity-history-\d{4}-\d{2}-\d{2}\.pdf"$/);
    assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
  });

  it('exports exactly the searched and filtered rows as CSV, across every page', SLOW, async () => {
    const res = await download('/export?format=csv&action=processed&from=2026-11-01&to=2026-11-08&search=58-000');
    assertOk(res);
    assert.match(res.headers['content-type'], /^text\/csv/);
    const lines = res.body.toString('utf8').replace(/^\uFEFF/, '').trim().split('\r\n');
    // Req 123's order and names, the same as the table on screen
    assert.equal(lines[0], 'Student ID,Action,Schedule version,Full name,GUC email,Role,Date and time,Reopening reason');
    assert.deepEqual(lines.slice(1).map((line) => line.split(',')[0]), ['58-0004', '58-0002']);
    assert.ok(lines[1].startsWith('58-0004,Processed,1,Mona Coordinator,'));
    // Cairo time: 2026-11-08T21:59Z is 23:59 on 8 November
    assert.ok(lines[1].includes(',"08/11/2026, 23:59",'));
  });

  it('exports one student\'s history, named after the student', SLOW, async () => {
    const res = await download('/students/58-2002/export?format=csv');
    assertOk(res);
    assert.match(res.headers['content-disposition'], /filename="schedule-activity-history-58-2002-\d{4}-\d{2}-\d{2}\.csv"/);
    const lines = res.body.toString('utf8').trim().split('\r\n');
    assert.equal(lines.length, 1 + 3);
    assert.ok(lines.slice(1).every((line) => line.startsWith('58-2002,'))); // Student ID is the first column
  });

  it('answers errors as JSON, before any file is sent', SLOW, async () => {
    const badFormat = await api().get(`${URL}/export?format=xlsx`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assertError(badFormat, 400);
    const unknown = await api().get(`${URL}/students/99-9999/export`).set('Authorization', `Bearer ${tokens.coordinator}`);
    assertError(unknown, 404, 'Advising student not found');
    const advisor = await api().get(`${URL}/export`).set('Authorization', `Bearer ${tokens.advisor}`);
    assertError(advisor, 403);
  });
});