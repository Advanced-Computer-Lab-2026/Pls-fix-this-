// The assistant and the student's Google Calendar, against Timeplex_test, with the real
// calendar-sync service, a fake model and a fake Google (the GOOGLE_* base-URL settings point at a
// local HTTP server, so no real account is touched). The assistant reads the student's main calendar
// and the "GUC Schedule" calendar; it prepares a one-time event as a card, and nothing reaches Google
// until the student confirms on the card (POST /chatbot/actions/:actionId/confirm).
//   Omar is connected with read access, Mona connected before the assistant could read calendars
//   (no read scope), Sara never connected.
import 'dotenv/config';
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import CalendarConnection from '../src/modules/calendar-sync/calendar-sync.model.js';
import ChatbotAction from '../src/modules/chatbot/chatbotAction.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import { encrypt } from '../src/core/utils/crypto.js';
import { cairoCalendarDate, startOfCairoDay, startOfNextCairoDay } from '../src/core/utils/cairoDate.js';
import { runTool, toolsFor } from '../src/modules/chatbot/tools/index.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const REFRESH_TOKEN = 'google-refresh-token-chat';
const TOKEN_KEY = 'cd'.repeat(32);
const APP_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const READ_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
const GUC_CALENDAR = 'guc-schedule@group.calendar.google.com';

// ---------- a fake Google ----------
const google = {
  calendars: new Map(), // id -> Map(eventId -> event)
  listQueries: [], // { calendarId, params } of each events list
  nextId: 1,
  reset() {
    this.calendars = new Map([['primary', new Map()], [GUC_CALENDAR, new Map()]]);
    this.listQueries = [];
  },
  add(calendarId, event) {
    const id = `evt${this.nextId++}`;
    this.calendars.get(calendarId).set(id, { id, ...event });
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
  if (url.pathname === '/oauth/token') {
    const form = Object.fromEntries(new URLSearchParams(text));
    return form.refresh_token === REFRESH_TOKEN
      ? send(200, { access_token: 'google-access-token', expires_in: 3599 })
      : send(400, { error: 'invalid_grant' });
  }
  if (req.headers.authorization !== 'Bearer google-access-token') return send(401, { error: { code: 401 } });

  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); // calendar, calendars, :id, events
  if (req.method === 'POST' && parts.length === 2) {
    const id = `cal${google.nextId++}@group.calendar.google.com`;
    google.calendars.set(id, new Map());
    return send(200, { id, ...JSON.parse(text) });
  }
  const calendar = google.calendars.get(parts[2]);
  if (!calendar) return send(404, { error: { code: 404 } });
  if (req.method === 'GET' && parts.length === 3) return send(200, { id: parts[2] });
  if (req.method === 'GET' && parts[3] === 'events') {
    google.listQueries.push({ calendarId: parts[2], params: Object.fromEntries(url.searchParams) });
    // Like Google: only the events that start inside the window asked for
    const [from, to] = ['timeMin', 'timeMax'].map((key) => (url.searchParams.get(key) ? new Date(url.searchParams.get(key)) : null));
    const inWindow = (event) => {
      const start = new Date(event.start?.dateTime ?? `${event.start?.date}T12:00:00`);
      return (!from || start >= from) && (!to || start < to);
    };
    return send(200, { items: [...calendar.values()].filter(inWindow) });
  }
  if (req.method === 'POST' && parts[3] === 'events') {
    const id = `evt${google.nextId++}`;
    calendar.set(id, { id, ...JSON.parse(text) });
    return send(200, { id, htmlLink: `https://calendar.example/event?eid=${id}` });
  }
  return send(404, { error: { code: 404 } });
});

const ENV = { GOOGLE_CLIENT_ID: 'test-client-id', GOOGLE_CLIENT_SECRET: 'test-client-secret', CALENDAR_TOKEN_KEY: TOKEN_KEY };
const savedEnv = {};

// ---------- the chatbot ----------
const users = {};
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

const today = cairoCalendarDate(new Date());
const plusDays = (n) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const DAY = plusDays(2);

// A fake model that calls the given tools in order, then answers. Each tool's text (what the real
// model would read) is kept in `seen`, and the history it was given in `history`.
let seen = [];
let history = [];
function agentCalling(calls, text = 'Here it is: check the card under this answer.') {
  setAgentForTests(async (run) => {
    seen = [];
    history = run.history;
    for (const { tool, input } of calls) {
      const definition = run.tools.find((candidate) => candidate.name === tool);
      assert.ok(definition, `${tool} is not one of this student's tools`);
      const result = await runTool(definition, run.ctx, input);
      assert.doesNotMatch(result, /[a-f0-9]{24}/, `${tool} showed the model an id`);
      seen.push(JSON.parse(result));
    }
    return { text, toolCalls: calls.map(({ tool }) => tool) };
  });
}

const ask = (who, message, chatId) =>
  api().post('/api/chatbot/messages').set(as(who)).send({ message, ...(chatId ? { chatId } : {}) });
const confirm = (who, actionId) => api().post(`/api/chatbot/actions/${actionId}/confirm`).set(as(who)).send({});
const QUIZ = { title: 'CSEN 701 quiz 2', date: DAY, startTime: '10:00', endTime: '11:00', location: 'C7.203' };

async function proposeQuiz(who, input = QUIZ, chatId) {
  agentCalling([{ tool: 'propose_calendar_event', input }]);
  const res = await ask(who, 'add my quiz to my calendar', chatId);
  assert.equal(res.status, 200, res.text);
  return res.body;
}

const connect = (user, scope) =>
  CalendarConnection.create({
    user: user._id, provider: 'google', refreshTokenEnc: encrypt(REFRESH_TOKEN, TOKEN_KEY), scope, calendarId: GUC_CALENDAR,
  });

before(async () => {
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${mock.address().port}`;
  Object.assign(ENV, { GOOGLE_OAUTH_BASE_URL: `${base}/oauth`, GOOGLE_CALENDAR_BASE_URL: `${base}/calendar` });
  for (const [name, value] of Object.entries(ENV)) {
    savedEnv[name] = process.env[name];
    process.env[name] = value;
  }

  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  users.omar = await createUser('student', { fullName: 'Omar Hassan', studentId: '58-1001' });
  users.mona = await createUser('student', { fullName: 'Mona Adel', studentId: '58-1002', studentType: 'advising' });
  users.sara = await createUser('student', { fullName: 'Sara Nabil', studentId: '58-1005' });
  for (const who of Object.keys(users)) tokens[who] = (await login(users[who])).accessToken;
  await connect(users.omar, `${APP_SCOPE} ${READ_SCOPE}`);
  await connect(users.mona, APP_SCOPE);
  setRetrieverForTests(async () => []);
}, VERY_SLOW);

after(async () => {
  setAgentForTests(null);
  setRetrieverForTests(null);
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await new Promise((resolve) => mock.close(resolve));
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

beforeEach(() => google.reset());

describe('reading the student\'s Google Calendar through the assistant', () => {
  it('is for both student types', () => {
    for (const type of ['normal', 'advising']) {
      const names = toolsFor(type).map((tool) => tool.name);
      assert.ok(names.includes('get_my_google_calendar') && names.includes('propose_calendar_event'), type);
    }
  });

  it('reads the main and the GUC Schedule calendars, in Cairo time and start order, without private details', SLOW, async () => {
    google.add('primary', {
      summary: 'Dentist', description: 'private notes', attendees: [{ email: 'doc@example.com' }],
      start: { dateTime: `${DAY}T15:00:00+02:00` }, end: { dateTime: `${DAY}T16:00:00+02:00` },
    });
    google.add('primary', { summary: 'Family trip', start: { date: DAY }, end: { date: plusDays(3) } });
    google.add(GUC_CALENDAR, {
      summary: 'CSEN 501 Databases (Lecture 1)', location: 'H14',
      start: { dateTime: `${DAY}T08:30:00`, timeZone: 'Africa/Cairo' }, end: { dateTime: `${DAY}T10:00:00`, timeZone: 'Africa/Cairo' },
      extendedProperties: { private: { source: 'guc-scheduling' } },
    });

    agentCalling([{ tool: 'get_my_google_calendar', input: { from: today, to: DAY } }], 'You have three things.');
    const res = await ask('omar', 'what is on my calendar?');
    assert.equal(res.status, 200, res.text);
    const [answer] = seen;
    assert.equal(answer.timeZone, 'Africa/Cairo');
    assert.deepEqual(answer.events.map((event) => event.title), ['Family trip', 'CSEN 501 Databases (Lecture 1)', 'Dentist']);
    const [trip, lecture, dentist] = answer.events;
    assert.deepEqual(trip, { title: 'Family trip', start: DAY, end: DAY, allDay: true, calendar: 'Main' });
    assert.equal(lecture.calendar, 'GUC Schedule');
    assert.equal(lecture.gucClass, true);
    assert.equal(lecture.start, `${DAY}T08:30`);
    assert.match(dentist.start, new RegExp(`^${DAY}T1[56]:00$`)); // 15:00 at +02:00 is 15:00 in Cairo winter, 16:00 in summer
    assert.doesNotMatch(JSON.stringify(answer), /private notes|doc@example\.com/);

    // the whole of each Cairo day, one occurrence of a recurring class at a time
    const primary = google.listQueries.find((query) => query.calendarId === 'primary');
    assert.equal(primary.params.timeMin, startOfCairoDay(today).toISOString());
    assert.equal(primary.params.timeMax, startOfNextCairoDay(DAY).toISOString());
    assert.equal(primary.params.singleEvents, 'true');
    assert.equal(google.listQueries.length, 2);
  });

  it('says what to do when the calendar is not connected, needs reconnecting, or the range is wrong', SLOW, async () => {
    agentCalling([{ tool: 'get_my_google_calendar', input: { from: today, to: DAY } }]);
    await ask('sara', 'what is on my calendar?');
    assert.match(seen[0].error, /not connected.*My schedule/);

    await ask('mona', 'what is on my calendar?');
    assert.match(seen[0].error, /Reconnect it on the My schedule page/);

    agentCalling([
      { tool: 'get_my_google_calendar', input: { from: today, to: plusDays(40) } },
      { tool: 'get_my_google_calendar', input: { from: DAY, to: today } },
      { tool: 'get_my_google_calendar', input: { from: 'next week', to: DAY } },
      { tool: 'get_my_google_calendar', input: { from: '2026-02-30', to: '2026-03-01' } },
    ]);
    await ask('omar', 'what is on my calendar?');
    assert.match(seen[0].error, /at most 31 days/);
    assert.match(seen[1].error, /on or after/);
    assert.match(seen[2].error, /must be a date like/);
    assert.match(seen[3].error, /real date/);
    assert.equal(google.listQueries.length, 0, 'Google was never asked');
  });
});

describe('adding an event through the assistant', () => {
  let chatId;
  let card;

  it('prepares a one-time event as a card, and adds nothing to Google', SLOW, async () => {
    const answer = await proposeQuiz('omar');
    chatId = answer.chatId;
    [card] = answer.cards;
    assert.equal(card.type, 'action');
    assert.equal(card.variant, 'calendarEvent');
    assert.equal(card.status, 'proposed');
    assert.deepEqual(
      { ...card.details },
      { ...QUIZ, calendarName: 'GUC Schedule', timeZone: 'Africa/Cairo' }
    );
    assert.match(seen[0].notAddedYet, /Nothing is added until the student presses it/);
    assert.equal(google.events(GUC_CALENDAR).length, 0);
    assert.equal(google.events('primary').length, 0);
  });

  it("gives the model the reason when an event can't be added, and saves no proposal", SLOW, async () => {
    const before = await ChatbotAction.countDocuments({ kind: 'calendarEvent' });
    agentCalling([
      { tool: 'propose_calendar_event', input: { ...QUIZ, endTime: '09:00' } },
      { tool: 'propose_calendar_event', input: { ...QUIZ, date: plusDays(-1) } },
      { tool: 'propose_calendar_event', input: { ...QUIZ, startTime: '25:00' } },
      { tool: 'propose_calendar_event', input: { date: DAY, startTime: '10:00', endTime: '11:00' } },
    ]);
    await ask('omar', 'add it');
    assert.match(seen[0].error, /end time must be after the start time/);
    assert.match(seen[1].error, /already over/);
    assert.match(seen[2].error, /must be a time like 14:30/);
    assert.match(seen[3].error, /"title" is required/);

    agentCalling([{ tool: 'propose_calendar_event', input: QUIZ }]);
    await ask('sara', 'add my quiz');
    assert.match(seen[0].error, /not connected.*My schedule/);
    assert.equal(await ChatbotAction.countDocuments({ kind: 'calendarEvent' }), before);
  });

  it('adds it to the GUC Schedule calendar when the student confirms, once, and the chat says so', SLOW, async () => {
    const res = await confirm('omar', card.actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'done');
    assert.match(res.body.card.result.htmlLink, /^https:\/\/calendar\.example\/event\?eid=evt/);
    assert.match(res.body.message.content, /^Done: \*\*CSEN 701 quiz 2\*\* on .* 10:00-11:00 \(Cairo time\) was added to the "GUC Schedule" calendar/);

    const [event] = google.events(GUC_CALENDAR);
    assert.equal(event.summary, 'CSEN 701 quiz 2');
    assert.equal(event.location, 'C7.203');
    assert.deepEqual(event.start, { dateTime: `${DAY}T10:00:00`, timeZone: 'Africa/Cairo' });
    assert.deepEqual(event.end, { dateTime: `${DAY}T11:00:00`, timeZone: 'Africa/Cairo' });
    assert.equal(event.recurrence, undefined, 'a one-time event');
    assert.equal(google.events('primary').length, 0, 'the main calendar is only read, never changed');

    assertError(await confirm('omar', card.actionId), 409, /already added/);
    assert.equal(google.events(GUC_CALENDAR).length, 1);
  });

  it('tells the model about the proposal and the outcome in the next question of the chat', SLOW, async () => {
    agentCalling([], 'Yes, it is in your calendar.');
    const res = await ask('omar', 'did it work?', chatId);
    assert.equal(res.status, 200, res.text);
    const text = history.map((message) => message.content).join('\n');
    assert.match(text, /\[A card under this answer proposed adding "CSEN 701 quiz 2" on .*it is in their Google Calendar\.\]/);
    assert.match(text, /Done: \*\*CSEN 701 quiz 2\*\*/);
  });

  it('creates the GUC Schedule calendar again when the student deleted it in Google', SLOW, async () => {
    const answer = await proposeQuiz('omar');
    google.calendars.delete(GUC_CALENDAR);
    const res = await confirm('omar', answer.cards[0].actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'done');
    const connection = await CalendarConnection.findOne({ user: users.omar._id }).lean();
    assert.notEqual(connection.calendarId, GUC_CALENDAR);
    assert.equal(google.events(connection.calendarId).length, 1);
    await CalendarConnection.updateOne({ _id: connection._id }, { $set: { calendarId: GUC_CALENDAR } });
  });

  it('fails with a clear reason when Google access was revoked meanwhile', SLOW, async () => {
    const answer = await proposeQuiz('mona', { ...QUIZ, title: 'Meeting' });
    assert.equal(answer.cards[0].status, 'proposed', 'adding needs no read access');
    await CalendarConnection.updateOne({ user: users.mona._id }, { $set: { refreshTokenEnc: encrypt('revoked', TOKEN_KEY) } });
    const res = await confirm('mona', answer.cards[0].actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'failed');
    assert.match(res.body.card.error, /no longer connected/);
    assert.match(res.body.message.content, /was not added to your Google Calendar/);
  });
});

describe('the semester at a glance (get_semester_load)', () => {
  // A term that is teaching now: it started 10 days ago and teaches for 8 more weeks
  before(async () => {
    const at = (n) => startOfCairoDay(plusDays(n));
    await AcademicTerm.create({
      academicYear: '2026/2027', season: 'Winter',
      startDate: at(-30), endDate: at(90), teachingStartDate: at(-10), teachingEndDate: at(56),
      registrationStartDate: at(-30), registrationEndDate: at(-20), advisingDeadline: at(-15), swapDeadline: at(-5),
    });
  }, SLOW);
  after(() => AcademicTerm.deleteMany({}));

  it('counts a quiz once with its real times, skips the classes the website synced, and draws the weeks as a card', SLOW, async () => {
    google.add('primary', {
      summary: 'CSEN 701 quiz 2', start: { dateTime: `${DAY}T10:00:00+02:00` }, end: { dateTime: `${DAY}T10:45:00+02:00` },
    });
    google.add(GUC_CALENDAR, {
      summary: 'CSEN 501 Databases (Lecture 1)',
      start: { dateTime: `${DAY}T08:30:00+02:00` }, end: { dateTime: `${DAY}T10:00:00+02:00` },
      extendedProperties: { private: { source: 'guc-scheduling' } },
    });

    agentCalling([{ tool: 'get_semester_load', input: {} }], 'Week 2 has your quiz.');
    const res = await ask('omar', 'show me my semester');
    assert.equal(res.status, 200, res.text);

    const [card] = res.body.cards;
    assert.equal(card.type, 'semesterLoad');
    const { load } = card;
    assert.equal(load.currentWeek, 2);
    const quizWeek = load.weeks.find((week) => week.from <= DAY && DAY <= week.to);
    assert.deepEqual(quizWeek.items, [
      { title: 'CSEN 701 quiz 2', kind: 'quiz', source: 'personal', date: DAY, startTime: '10:00', endTime: '10:45', points: 3 },
    ]);
    // the synced lecture is never a personal item, in any week
    assert.ok(load.weeks.every((week) => week.items.every((item) => !item.title.includes('Lecture'))));
    assert.equal(load.weeks.reduce((sum, week) => sum + week.personal, 0), 3);
    // Google was read in pieces of at most 31 days, both calendars each time
    assert.ok(google.listQueries.length >= 4);

    const forModel = seen[0];
    assert.equal(forModel.peakWeek, quizWeek.week);
    assert.deepEqual(forModel.weeks.find((week) => week.week === quizWeek.week).items, [
      { title: 'CSEN 701 quiz 2', source: 'personal', date: DAY, startTime: '10:00', endTime: '10:45' },
    ]);
  });

  it('answers about one week without drawing the chart again', SLOW, async () => {
    google.add('primary', {
      summary: 'CSEN 701 quiz 2', start: { dateTime: `${DAY}T10:00:00+02:00` }, end: { dateTime: `${DAY}T10:45:00+02:00` },
    });
    agentCalling([{ tool: 'get_semester_load', input: { week: 2 } }], 'Focus on your quiz.');
    const res = await ask('omar', 'What should I focus on in week 2?');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.cards ?? [], []);
    assert.equal(seen[0].week.week, 2);
    assert.equal(seen[0].weeks, undefined);

    agentCalling([{ tool: 'get_semester_load', input: { week: 99 } }], 'No such week.');
    await ask('omar', 'week 99?');
    assert.match(seen[0].error, /weeks 1 to \d+/);
  });
});
