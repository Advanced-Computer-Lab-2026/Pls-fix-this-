// API tests for Google Calendar sync, run against Timeplex_test. Google itself is replaced by a
// local HTTP server (the GOOGLE_* base-URL settings point at it), so no real account is touched.
import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import Instructor from '../src/modules/courseOfferings/instructors.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import CalendarConnection from '../src/modules/calendar-sync/calendar-sync.model.js';
import { assertTestDb, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login, allKeys } from './helpers/authFixtures.js';

const SLOW = { timeout: 120_000 };
const REFRESH_TOKEN = 'google-refresh-token-123';
const SCOPES = 'https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.readonly';

// ---------- a fake Google ----------
const google = {
  calendars: new Map(), // id -> Map(eventId -> event)
  tokenRequests: [],
  revoked: [],
  failRefresh: false,
  nextId: 1,
  reset() {
    this.calendars.clear();
    this.tokenRequests = [];
    this.revoked = [];
    this.failRefresh = false;
  },
  events(calendarId) {
    return [...(this.calendars.get(calendarId)?.values() ?? [])];
  },
};

function readBody(req) {
  return new Promise((resolve) => {
    let text = '';
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => resolve(text));
  });
}

const mock = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const text = await readBody(req);
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const authorized = req.headers.authorization === 'Bearer google-access-token';

  if (url.pathname === '/oauth/token') {
    const form = Object.fromEntries(new URLSearchParams(text));
    google.tokenRequests.push(form);
    if (form.grant_type === 'authorization_code') {
      return form.code === 'good-code'
        ? send(200, { access_token: 'google-access-token', refresh_token: REFRESH_TOKEN, expires_in: 3599, scope: SCOPES })
        : send(400, { error: 'invalid_grant' });
    }
    if (google.failRefresh || form.refresh_token !== REFRESH_TOKEN) return send(400, { error: 'invalid_grant' });
    return send(200, { access_token: 'google-access-token', expires_in: 3599 });
  }
  if (url.pathname === '/oauth/revoke') {
    google.revoked.push(Object.fromEntries(new URLSearchParams(text)).token);
    return send(200, {});
  }

  if (!authorized) return send(401, { error: { code: 401 } });
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); // calendar, calendars, :id, events, :eventId
  if (req.method === 'POST' && parts.length === 2) {
    const id = `cal${google.nextId++}@group.calendar.google.com`;
    google.calendars.set(id, new Map());
    return send(200, { id, ...JSON.parse(text) });
  }
  const calendar = google.calendars.get(parts[2]);
  if (!calendar) return send(404, { error: { code: 404 } });
  if (req.method === 'GET' && parts.length === 3) return send(200, { id: parts[2] });
  if (req.method === 'POST' && parts[3] === 'events') {
    const id = `evt${google.nextId++}`;
    calendar.set(id, { id, ...JSON.parse(text) });
    return send(200, { id, htmlLink: `https://calendar.example/event?eid=${id}` });
  }
  if (req.method === 'DELETE' && parts[3] === 'events') {
    return calendar.delete(parts[4]) ? send(204) : send(410, { error: { code: 410 } });
  }
  return send(404, { error: { code: 404 } });
});

// ---------- fixtures ----------
let term;
let otherTerm;
let studentUser;
let student; // access token
let pendingStudent; // access token: a schedule that is not processed yet
let advisor; // access token

const as = (token, method, url) => api()[method](url).set('Authorization', `Bearer ${token}`);
const termBody = (t = term) => ({ termId: String(t._id) });

const ENV = {
  GOOGLE_CLIENT_ID: 'test-client-id',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/calendar/google/callback',
  CLIENT_URL: 'http://client.test',
  CALENDAR_TOKEN_KEY: 'ab'.repeat(32),
  GOOGLE_AUTH_URL: 'https://accounts.example/auth',
};
const savedEnv = {};

async function addSchedule(user, status, slots) {
  assertTestDb();
  const schedule = await Schedule.create({ student: user._id, termId: term._id, studentType: 'normal', status });
  await ScheduleSlot.insertMany(slots.map((slot) => ({ scheduleId: schedule._id, slotId: slot._id })));
}

// Goes through connect → Google consent → callback, as the browser would
async function connectAndConsent(token, { code = 'good-code', termId = term._id } = {}) {
  const res = await as(token, 'post', '/api/calendar/google/connect').send({ termId: String(termId) });
  assert.equal(res.status, 200, res.text);
  const state = new URL(res.body.authUrl).searchParams.get('state');
  const callback = await api().get(`/api/calendar/google/callback?state=${encodeURIComponent(state)}&code=${code}&scope=x`);
  assert.equal(callback.status, 302, callback.text);
  return new URL(callback.headers.location);
}

describe('Google Calendar sync', SLOW, () => {
  before(async () => {
    await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${mock.address().port}`;
    Object.assign(ENV, { GOOGLE_OAUTH_BASE_URL: `${base}/oauth`, GOOGLE_CALENDAR_BASE_URL: `${base}/calendar` });
    for (const [name, value] of Object.entries(ENV)) {
      savedEnv[name] = process.env[name];
      process.env[name] = value;
    }

    await connectTestDb();
    await buildIndexes();
    await clearTestDb();

    const admin = await createUser('administrator');
    studentUser = await createUser('student');
    student = (await login(studentUser)).accessToken;
    const pendingUser = await createUser('student', { studentType: 'advising' });
    pendingStudent = (await login(pendingUser)).accessToken;
    advisor = (await login(await createUser('advisor'))).accessToken;

    const dates = (year) => ({
      startDate: new Date(`${year}-09-01`),
      endDate: new Date(`${year + 1}-01-31`),
      teachingStartDate: new Date(`${year}-09-15`), // a Tuesday in 2026
      teachingEndDate: new Date(`${year}-12-31`),
      registrationStartDate: new Date(`${year}-09-01`),
      registrationEndDate: new Date(`${year}-09-14`),
      advisingDeadline: new Date(`${year}-09-20`),
      swapDeadline: new Date(`${year}-09-25`),
    });
    term = await AcademicTerm.create({ academicYear: '2026/2027', season: 'Winter', ...dates(2026) });
    otherTerm = await AcademicTerm.create({ academicYear: '2030/2031', season: 'Winter', ...dates(2030) });

    const course = await Course.create({
      code: 'CSEN 501', name: 'Databases', lectureHours: 2, tutorialHours: 2, labHours: 0,
      creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'],
    });
    const instructor = await Instructor.create({ name: 'Dr. Amr', email: 'amr@guc.edu.eg' });
    const offering = await CourseOffering.create({
      course: course._id, term: term._id, eligibleGroups: [{ major: 'CSEN', semester: 5 }],
      status: 'published', createdBy: admin._id, instructors: [instructor._id],
    });
    const base2 = { offering: offering._id, term: term._id, course: course._id, maxCapacity: 25 };
    const lecture = await Slot.create({
      ...base2, type: 'Lecture', groupNumber: 1, day: 'Mon', startTime: '08:30', endTime: '10:00', room: 'H14', instructor: instructor._id,
    });
    const tutorial = await Slot.create({
      ...base2, type: 'Tutorial', groupNumber: 3, lectureGroup: 1, day: 'Sat', startTime: '10:15', endTime: '11:45', room: 'C7.203',
    });

    await addSchedule(studentUser, 'Processed', [lecture, tutorial]);
    await addSchedule(pendingUser, 'Ready for Student Review', [lecture]);
  });

  after(async () => {
    for (const [name, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await new Promise((resolve) => mock.close(resolve));
    await dropTestDb();
  });

  beforeEach(async () => {
    google.reset();
    assertTestDb();
    await CalendarConnection.deleteMany({});
  });

  it('is for students only', async () => {
    assertError(await api().get('/api/calendar/google/status'), 401);
    assertError(await as(advisor, 'get', '/api/calendar/google/status'), 403);
    assertError(await as(advisor, 'post', '/api/calendar/google/sync').send(termBody()), 403);
    assertError(await as(student, 'post', '/api/calendar/google/connect').send({}), 400);
  });

  it('starts as not connected, and sync asks to connect first', async () => {
    const res = await as(student, 'get', '/api/calendar/google/status');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.calendar, { provider: 'google', connected: false, calendarName: 'GUC Schedule', lastSyncedAt: null, canRead: false });
    assertError(await as(student, 'post', '/api/calendar/google/sync').send(termBody()), 409, /Connect your Google account/);
  });

  it('connect returns Google\'s consent URL with a least-privilege scope and offline access', async () => {
    const res = await as(student, 'post', '/api/calendar/google/connect').send(termBody());
    assert.equal(res.status, 200, res.text);
    const url = new URL(res.body.authUrl);
    assert.equal(url.origin + url.pathname, 'https://accounts.example/auth');
    assert.equal(url.searchParams.get('client_id'), 'test-client-id');
    // the app's own calendar, and reading (never changing) the student's events
    assert.equal(url.searchParams.get('scope'), SCOPES);
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.ok(url.searchParams.get('state').length >= 40);
    // only a hash of the state is stored
    const stored = await CalendarConnection.findOne({ user: studentUser._id }).lean();
    assert.notEqual(stored.oauthStateHash, url.searchParams.get('state'));
  });

  it('consent creates weekly recurring events for the teaching period in Cairo time', async () => {
    const back = await connectAndConsent(student);
    assert.equal(back.origin + back.pathname, 'http://client.test/schedule');
    assert.equal(back.searchParams.get('calendar'), 'synced', back.searchParams.get('reason'));
    assert.equal(back.searchParams.get('events'), '2');
    assert.equal(back.searchParams.get('termId'), String(term._id));

    const [calendarId] = google.calendars.keys();
    const events = google.events(calendarId).sort((a, b) => a.start.dateTime.localeCompare(b.start.dateTime));
    assert.equal(events.length, 2);

    const [tutorial, lecture] = events; // Sat 19 Sep comes before Mon 21 Sep
    assert.deepEqual(lecture.start, { dateTime: '2026-09-21T08:30:00', timeZone: 'Africa/Cairo' });
    assert.deepEqual(lecture.end, { dateTime: '2026-09-21T10:00:00', timeZone: 'Africa/Cairo' });
    assert.deepEqual(lecture.recurrence, ['RRULE:FREQ=WEEKLY;UNTIL=20261231T235959Z']);
    assert.equal(lecture.summary, 'CSEN 501 Databases (Lecture 1)');
    assert.equal(lecture.location, 'H14');
    assert.match(lecture.description, /Instructor: Dr. Amr/);
    assert.equal(tutorial.start.dateTime, '2026-09-19T10:15:00');
    assert.doesNotMatch(tutorial.description, /Instructor/); // none on this slot

    // the refresh token is stored encrypted, never in plain text, and there is no password
    const stored = await CalendarConnection.findOne({ user: studentUser._id }).select('+refreshTokenEnc').lean();
    assert.ok(stored.refreshTokenEnc);
    assert.ok(!JSON.stringify(stored).includes(REFRESH_TOKEN));
    assert.ok(!allKeys(stored).some((key) => /password/i.test(key)));
    assert.equal(stored.oauthStateHash, undefined);

    const status = await as(student, 'get', `/api/calendar/google/status?termId=${term._id}`);
    assert.equal(status.body.calendar.connected, true);
    assert.ok(status.body.calendar.lastSyncedAt);
    assert.equal(status.body.calendar.canRead, true, 'the granted scopes are kept');
  });

  it('asks a student connected before the assistant could read calendars to reconnect', async () => {
    await connectAndConsent(student);
    await CalendarConnection.updateOne({ user: studentUser._id }, { $unset: { scope: 1 } });
    const status = await as(student, 'get', '/api/calendar/google/status');
    assert.equal(status.body.calendar.connected, true);
    assert.equal(status.body.calendar.canRead, false);
  });

  it('re-sync replaces the earlier events instead of duplicating them', async () => {
    await connectAndConsent(student);
    const [calendarId] = google.calendars.keys();
    const firstIds = google.events(calendarId).map((event) => event.id);

    const res = await as(student, 'post', '/api/calendar/google/sync').send(termBody());
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.sync.eventsCreated, 2);
    assert.equal(res.body.sync.timeZone, 'Africa/Cairo');
    assert.equal(google.calendars.size, 1);
    const events = google.events(calendarId);
    assert.equal(events.length, 2);
    assert.ok(events.every((event) => !firstIds.includes(event.id)));
    assert.equal(google.tokenRequests.at(-1).grant_type, 'refresh_token');
  });

  it('recreates the calendar when the student deleted it in Google', async () => {
    await connectAndConsent(student);
    google.calendars.clear();
    const res = await as(student, 'post', '/api/calendar/google/sync').send(termBody());
    assert.equal(res.status, 200, res.text);
    assert.equal(google.calendars.size, 1);
    assert.equal(google.events([...google.calendars.keys()][0]).length, 2);
  });

  it('a revoked Google grant asks the student to connect again', async () => {
    await connectAndConsent(student);
    google.failRefresh = true;
    assertError(await as(student, 'post', '/api/calendar/google/sync').send(termBody()), 409, /Connect it again/);
    const status = await as(student, 'get', '/api/calendar/google/status');
    assert.equal(status.body.calendar.connected, false);
  });

  it('only a processed schedule can be synced', async () => {
    const back = await connectAndConsent(pendingStudent);
    assert.equal(back.searchParams.get('calendar'), 'error');
    assert.match(back.searchParams.get('reason'), /processed/);
    assertError(await as(pendingStudent, 'post', '/api/calendar/google/sync').send(termBody()), 409, /processed/);
    assertError(await as(student, 'post', '/api/calendar/google/sync').send(termBody(otherTerm)), 404, /No schedule/);
  });

  it('a bad, reused or refused callback sends the student back with an error', async () => {
    const unknown = await api().get('/api/calendar/google/callback?state=nope&code=good-code');
    assert.equal(unknown.status, 302);
    assert.equal(new URL(unknown.headers.location).searchParams.get('calendar'), 'error');

    const res = await as(student, 'post', '/api/calendar/google/connect').send(termBody());
    const state = new URL(res.body.authUrl).searchParams.get('state');
    const denied = await api().get(`/api/calendar/google/callback?state=${state}&error=access_denied`);
    assert.match(new URL(denied.headers.location).searchParams.get('reason'), /not allowed/);
    // the state was used up
    const replay = await api().get(`/api/calendar/google/callback?state=${state}&code=good-code`);
    assert.match(new URL(replay.headers.location).searchParams.get('reason'), /expired/);
    assert.equal(google.calendars.size, 0);

    const badCode = await connectAndConsent(student, { code: 'bad-code' });
    assert.equal(badCode.searchParams.get('calendar'), 'error');
  });

  it('an expired state is refused', async () => {
    const res = await as(student, 'post', '/api/calendar/google/connect').send(termBody());
    const state = new URL(res.body.authUrl).searchParams.get('state');
    await CalendarConnection.updateOne({ user: studentUser._id }, { oauthStateExpiresAt: new Date(Date.now() - 1000) });
    const back = await api().get(`/api/calendar/google/callback?state=${state}&code=good-code`);
    assert.match(new URL(back.headers.location).searchParams.get('reason'), /expired/);
  });

  it('disconnect revokes the grant and deletes the stored token', async () => {
    assertError(await as(student, 'delete', '/api/calendar/google'), 404);
    await connectAndConsent(student);
    const res = await as(student, 'delete', '/api/calendar/google');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(google.revoked, [REFRESH_TOKEN]);
    assert.equal(await CalendarConnection.countDocuments({ user: studentUser._id }), 0);
  });

  it('answers 503 when Google is not configured', async () => {
    const saved = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    try {
      assertError(await as(student, 'post', '/api/calendar/google/connect').send(termBody()), 503);
    } finally {
      process.env.GOOGLE_CLIENT_ID = saved;
    }
  });
});
