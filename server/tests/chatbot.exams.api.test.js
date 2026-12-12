// The assistant and the student's exams, against Timeplex_test, with the real exams and calendar-sync
// services, a fake model and a fake Google (a local HTTP server, so no real account is touched). The
// assistant reads the exam timetable and the clashes; it prepares the exams for Google Calendar, a way
// to sit a clash or withdrawing a back-to-back request as a card, and nothing happens until the
// student confirms on the card (POST /chatbot/actions/:actionId/confirm).
//   Mona: advising, MATH 103 and CSEN 301 midterms at the same time (a clash). Her MATH 103 final is
//   at 13:00 (its alternate midterm fits at 10:00-12:00); her CSEN 301 final shares its day with her
//   PHYS 301 final, so moving the CSEN 301 midterm there is not allowed.
//   Nour: normal, CSEN 301 and PHYS 301, one midterm already over. Sara: normal, never connected.
import 'dotenv/config';
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import CourseOffering from '../src/modules/courseOfferings/courseOfferings.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import { Schedule, ScheduleSlot } from '../src/modules/schedules/schedules.model.js';
import ClashCase from '../src/modules/exams/clash-cases.model.js';
import CalendarConnection from '../src/modules/calendar-sync/calendar-sync.model.js';
import ChatbotAction from '../src/modules/chatbot/chatbotAction.model.js';
import { addDays } from '../src/modules/exams/exams.rules.js';
import { encrypt } from '../src/core/utils/crypto.js';
import { cairoCalendarDate } from '../src/core/utils/cairoDate.js';
import { runTool, toolsFor } from '../src/modules/chatbot/tools/index.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_TOKEN = 'google-refresh-token-exams';
const TOKEN_KEY = 'ef'.repeat(32);
const APP_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const GUC_CALENDAR = 'guc-schedule-exams@group.calendar.google.com';
const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

// ---------- a fake Google ----------
const google = {
  calendars: new Map(),
  nextId: 1,
  reset() {
    this.calendars = new Map([['primary', new Map()], [GUC_CALENDAR, new Map()]]);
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

const googleServer = http.createServer(async (req, res) => {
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
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  const calendar = google.calendars.get(parts[2]);
  if (!calendar) return send(404, { error: { code: 404 } });
  if (req.method === 'GET' && parts.length === 3) return send(200, { id: parts[2] });
  if (req.method === 'GET' && parts[3] === 'events') {
    // Like Google: the events starting in the window, with the private property asked for
    const [from, to] = ['timeMin', 'timeMax'].map((key) => new Date(url.searchParams.get(key)));
    const property = url.searchParams.get('privateExtendedProperty');
    const [name, value] = property ? property.split('=') : [];
    const items = [...calendar.values()].filter((event) => {
      const start = new Date(event.start?.dateTime ? `${event.start.dateTime}+02:00` : `${event.start?.date}T12:00:00Z`);
      return start >= from && start < to && (!property || event.extendedProperties?.private?.[name] === value);
    });
    return send(200, { items });
  }
  if (req.method === 'POST' && parts[3] === 'events') {
    const id = `evt${google.nextId++}`;
    calendar.set(id, { id, ...JSON.parse(text) });
    return send(200, { id, htmlLink: `https://calendar.example/event?eid=${id}` });
  }
  return send(404, { error: { code: 404 } });
});

// Resend is stood in for (no real email); every other call goes to the fake Google above
const outbox = [];
const ENV = {
  GOOGLE_CLIENT_ID: 'test-client-id', GOOGLE_CLIENT_SECRET: 'test-client-secret', CALENDAR_TOKEN_KEY: TOKEN_KEY,
  RESEND_API_KEY: 're_test_key_that_is_not_real', EMAIL_FROM: 'Advisely <no-reply@auth.advisely.site>', EMAIL_FROM_NOTIFY: 'Advisely <no-reply@notify.advisely.site>',
};
const savedEnv = {};

// ---------- the school and the chatbot ----------
const users = {};
const tokens = {};
const courses = {};
let term;
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

const today = cairoCalendarDate(new Date());
const PAST = addDays(today, -2);
const M1 = addDays(today, 21);
const F1 = addDays(today, 42);
const F3 = addDays(today, 44);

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

const ask = async (who, message, chatId) => {
  const res = await api().post('/api/chatbot/messages').set(as(who)).send({ message, ...(chatId ? { chatId } : {}) });
  assert.equal(res.status, 200, res.text);
  return res.body;
};
const confirm = (who, actionId) => api().post(`/api/chatbot/actions/${actionId}/confirm`).set(as(who)).send({});
async function propose(who, tool, input, chatId) {
  agentCalling([{ tool, input }]);
  return ask(who, 'please', chatId);
}
const addExam = (kind, code, date, startTime) =>
  api().post('/api/exams').set(as('admin')).send({ termId: String(term._id), kind, courseCode: code, date, startTime });

before(async () => {
  await new Promise((resolve) => googleServer.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${googleServer.address().port}`;
  Object.assign(ENV, { GOOGLE_OAUTH_BASE_URL: `${base}/oauth`, GOOGLE_CALENDAR_BASE_URL: `${base}/calendar` });
  for (const [name, value] of Object.entries(ENV)) {
    savedEnv[name] = process.env[name];
    process.env[name] = value;
  }
  const realFetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url) === RESEND_EMAILS_URL) {
      outbox.push(JSON.parse(options.body));
      return Response.json({ id: randomUUID() });
    }
    assert.ok(String(url).startsWith(base), `unexpected network call to ${url}`);
    return realFetch(url, options);
  });

  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  const now = Date.now();
  term = await AcademicTerm.create({
    academicYear: '2026/2027', season: 'Winter',
    startDate: new Date(now - 60 * DAY_MS), endDate: new Date(now + 120 * DAY_MS),
    teachingStartDate: new Date(now - 50 * DAY_MS), teachingEndDate: new Date(now + 40 * DAY_MS),
    registrationStartDate: new Date(now - 70 * DAY_MS), registrationEndDate: new Date(now - 65 * DAY_MS),
    advisingDeadline: new Date(now - 64 * DAY_MS), swapDeadline: new Date(now - 64 * DAY_MS),
  });
  users.admin = await createUser('administrator');
  users.advisor = await createUser('advisor', { fullName: 'Hoda Advisor', inAdvisingSystem: true });

  const courseDefs = [
    ['MATH 103', [{ major: 'CSEN', semester: 1 }]],
    ['CSEN 301', [{ major: 'CSEN', semester: 3 }]],
    ['PHYS 301', [{ major: 'CSEN', semester: 3 }]],
  ];
  const slots = {};
  let hour = 8;
  for (const [code, recommendedFor] of courseDefs) {
    courses[code] = await Course.create({
      code, name: `${code} course`, major: 'CSEN', recommendedFor, lectureHours: 2, tutorialHours: 2, labHours: 0,
      creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'],
    });
    const offering = await CourseOffering.create({
      course: courses[code]._id, term: term._id, eligibleGroups: [{ major: 'CSEN', semester: 1 }], status: 'published', createdBy: users.admin._id,
    });
    slots[code] = await Slot.create({
      offering: offering._id, term: term._id, course: courses[code]._id, type: 'Lecture', groupNumber: 1,
      day: 'Sun', startTime: `${String(hour).padStart(2, '0')}:00`, endTime: `${String(hour + 1).padStart(2, '0')}:00`, room: `H${hour}`, maxCapacity: 100,
    });
    hour += 1;
  }
  const register = async (user, studentType, codes) => {
    const schedule = await Schedule.create({ student: user._id, termId: term._id, studentType, status: 'Processed' });
    await ScheduleSlot.insertMany(codes.map((c) => ({ scheduleId: schedule._id, slotId: slots[c]._id })));
  };
  users.mona = await createUser('student', { fullName: 'Mona Adel', studentId: '58-3001', studentType: 'advising', advisorId: users.advisor._id, currentSemester: 5 });
  users.nour = await createUser('student', { fullName: 'Nour Normal', studentId: '58-3002', major: 'CSEN', currentSemester: 3 });
  users.sara = await createUser('student', { fullName: 'Sara Nabil', studentId: '58-3003', major: 'CSEN', currentSemester: 3 });
  await register(users.mona, 'advising', ['MATH 103', 'CSEN 301', 'PHYS 301']);
  await register(users.nour, 'normal', ['CSEN 301', 'PHYS 301']);
  await register(users.sara, 'normal', ['CSEN 301', 'PHYS 301']);
  for (const who of ['admin', 'mona', 'nour', 'sara']) tokens[who] = (await login(users[who])).accessToken;
  for (const who of ['mona', 'nour']) {
    await CalendarConnection.create({
      user: users[who]._id, provider: 'google', refreshTokenEnc: encrypt(REFRESH_TOKEN, TOKEN_KEY), scope: APP_SCOPE, calendarId: GUC_CALENDAR,
    });
  }

  // Midterms: MATH 103 and CSEN 301 at the same time (Mona's clash; different majors' semesters);
  // PHYS 301's is already over. The CSEN 301 and PHYS 301 finals share a day (morning, afternoon).
  for (const [kind, code, date, start] of [
    ['midterm', 'MATH 103', M1, '09:00'], ['midterm', 'CSEN 301', M1, '09:00'], ['midterm', 'PHYS 301', PAST, '13:00'],
    ['final', 'MATH 103', F1, '13:00'], ['final', 'CSEN 301', F3, '13:00'], ['final', 'PHYS 301', F3, '09:00'],
  ]) {
    const res = await addExam(kind, code, date, start);
    assert.equal(res.status, 201, res.text);
  }
  setRetrieverForTests(async () => []);
}, VERY_SLOW);

after(async () => {
  setAgentForTests(null);
  setRetrieverForTests(null);
  mock.restoreAll();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await new Promise((resolve) => googleServer.close(resolve));
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('the exam timetable through the assistant', () => {
  it('gives every student the timetable and the calendar card, and only advising students the clash tools', () => {
    const normal = toolsFor('normal').map((tool) => tool.name);
    const advising = toolsFor('advising').map((tool) => tool.name);
    for (const name of ['get_my_exam_timetable', 'propose_exams_to_calendar']) assert.ok(normal.includes(name) && advising.includes(name), name);
    for (const name of ['get_my_exam_clashes', 'get_exam_clash_options', 'propose_exam_clash_choice', 'propose_exam_clash_withdraw']) {
      assert.ok(advising.includes(name), name);
      assert.ok(!normal.includes(name), name);
    }
  });

  it('says nothing is published yet, and offers nothing to add', SLOW, async () => {
    agentCalling([{ tool: 'get_my_exam_timetable', input: {} }, { tool: 'propose_exams_to_calendar', input: {} }]);
    await ask('nour', 'when are my exams?');
    assert.deepEqual(seen[0].exams, []);
    assert.match(seen[0].note, /not published yet/);
    assert.match(seen[1].error, /not published yet/);
  });

  it('shows the published midterms and finals, without ids, and links the My exams page', SLOW, async () => {
    for (const kind of ['midterm', 'final']) {
      const res = await api().post('/api/exams/publish').set(as('admin')).send({ termId: String(term._id), kind });
      assert.equal(res.status, 200, res.text);
    }
    agentCalling([{ tool: 'get_my_exam_timetable', input: {} }], 'Your exams are listed.');
    const answer = await ask('nour', 'when are my exams?');
    const view = seen[0];
    assert.deepEqual(view.published.sort(), ['final', 'midterm']);
    assert.deepEqual(view.exams.map((e) => `${e.course} ${e.exam} ${e.date} ${e.time}`), [
      `PHYS 301 Midterm ${PAST} 13:00-15:00`,
      `CSEN 301 Midterm ${M1} 09:00-11:00`,
      `PHYS 301 Final ${F3} 09:00-12:00`,
      `CSEN 301 Final ${F3} 13:00-16:00`,
    ]);
    assert.ok(answer.links.some((link) => link.to === '/my-exams'), JSON.stringify(answer.links));
  });
});

describe('adding the exams to Google Calendar through the assistant', () => {
  let chatId;
  let card;
  beforeEach(() => {
    if (!google.calendars.size) google.reset();
  });

  it('prepares the upcoming exams on one card, and adds nothing to Google', SLOW, async () => {
    const answer = await propose('nour', 'propose_exams_to_calendar', {});
    chatId = answer.chatId;
    [card] = answer.cards;
    assert.equal(card.variant, 'examEvents');
    assert.equal(card.status, 'proposed');
    assert.equal(card.details.count, 3, 'the PHYS 301 midterm is over');
    assert.deepEqual(card.details.events[0], { title: 'CSEN 301 Midterm', date: M1, startTime: '09:00', endTime: '11:00', notes: 'CSEN 301 course' });
    assert.doesNotMatch(JSON.stringify(card), /exam:/, 'the keys stay on the server');
    assert.match(seen[0].notAddedYet, /Nothing is added until the student presses it/);
    assert.equal(google.events(GUC_CALENDAR).length, 0);
  });

  it('adds them when the student confirms, and the chat says so', SLOW, async () => {
    const res = await confirm('nour', card.actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'done');
    assert.equal(res.body.card.result.added.length, 3);
    assert.equal(res.body.card.result.skipped.length, 0);
    assert.equal(res.body.message.content, 'Done: 3 exams added to the "GUC Schedule" calendar in your Google Calendar.');
    const events = google.events(GUC_CALENDAR);
    assert.deepEqual(events.map((e) => e.summary), ['CSEN 301 Midterm', 'PHYS 301 Final', 'CSEN 301 Final']);
    assert.deepEqual(events[0].start, { dateTime: `${M1}T09:00:00`, timeZone: 'Africa/Cairo' });
    assert.ok(events.every((e) => e.extendedProperties.private.source === 'guc-assistant' && e.extendedProperties.private.eventKey.startsWith('exam:')));
    assertError(await confirm('nour', card.actionId), 409, /already added/);
  });

  it('skips the exams already in the calendar when asked again', SLOW, async () => {
    const answer = await propose('nour', 'propose_exams_to_calendar', {}, chatId);
    const res = await confirm('nour', answer.cards[0].actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.result.added.length, 0);
    assert.equal(res.body.card.result.skipped.length, 3);
    assert.equal(res.body.message.content, 'Done: nothing new was added; 3 exams were already there.');
    assert.equal(google.events(GUC_CALENDAR).length, 3);
  });

  it('adds only the kinds or courses asked, and tells the model what is wrong otherwise, saving nothing', SLOW, async () => {
    agentCalling([
      { tool: 'propose_exams_to_calendar', input: { kinds: ['final'], courseCodes: ['phys301'] } },
    ]);
    await ask('nour', 'add my physics final');
    assert.deepEqual(seen[0].exams, [`PHYS 301 Final: ${F3} 09:00-12:00`]);

    const before = await ChatbotAction.countDocuments({ kind: 'examEvents' });
    agentCalling([
      { tool: 'propose_exams_to_calendar', input: { courseCodes: ['MATH 103'] } },
      { tool: 'propose_exams_to_calendar', input: { kinds: ['makeup'] } },
    ]);
    await ask('nour', 'add my math exam');
    assert.match(seen[0].error, /nothing to add/);
    assert.match(seen[1].error, /"kinds\[0\]" must be one of/);
    agentCalling([{ tool: 'propose_exams_to_calendar', input: {} }]);
    await ask('sara', 'add my exams');
    assert.match(seen[0].error, /not connected.*My schedule/);
    assert.equal(await ChatbotAction.countDocuments({ kind: 'examEvents' }), before);
  });

  it("never lets another student confirm the card", SLOW, async () => {
    const answer = await propose('nour', 'propose_exams_to_calendar', {});
    assertError(await confirm('mona', answer.cards[0].actionId), 404);
  });
});

describe('an exam clash through the assistant', () => {
  const clashCase = () => ClashCase.findOne({ student: users.mona._id, kind: 'midterm' }).lean();

  it('lists the clash and its options without ids, by the kind and any course', SLOW, async () => {
    agentCalling([
      { tool: 'get_my_exam_clashes', input: {} },
      { tool: 'get_exam_clash_options', input: { kind: 'midterm', courseCode: 'math103' } },
      { tool: 'get_exam_clash_options', input: { kind: 'final', courseCode: 'MATH 103' } },
    ], 'You have one clash.');
    const answer = await ask('mona', 'do I have a clash? what are my options?');
    const [list, options, none] = seen;
    assert.equal(list.clashes.length, 1);
    assert.equal(list.clashes[0].status, 'Open');
    assert.equal(list.clashes[0].deadlineToChoose, addDays(M1, -3));
    assert.deepEqual(options.options.map((o) => o.moveCourses), [[], ['MATH 103'], ['CSEN 301']]);
    assert.equal(options.options[0].needsCoordinatorApproval, true);
    assert.equal(options.options[1].valid, true);
    assert.match(options.options[1].does, new RegExp(`MATH 103 midterm on its final day \\(${F1}\\) at 10:00-12:00`));
    assert.equal(options.options[2].valid, false);
    assert.match(options.options[2].cannotBecause[0], /already sit the PHYS 301 final/);
    assert.match(none.error, /no final clash with MATH 103\. Your clashes: midterm: (MATH 103 and CSEN 301|CSEN 301 and MATH 103)$/);
    assert.ok(answer.links.some((link) => link.to === '/exam-clashes'), JSON.stringify(answer.links));
  });

  it('refuses an option that is not valid or not offered, saving nothing', SLOW, async () => {
    const before = await ChatbotAction.countDocuments({ kind: 'examClashChoice' });
    agentCalling([
      { tool: 'propose_exam_clash_choice', input: { kind: 'midterm', courseCode: 'CSEN 301', moveCourses: ['CSEN 301'] } },
      { tool: 'propose_exam_clash_choice', input: { kind: 'midterm', courseCode: 'CSEN 301', moveCourses: ['PHYS 301'] } },
    ]);
    await ask('mona', 'move CSEN 301');
    assert.match(seen[0].error, /already sit the PHYS 301 final/);
    assert.match(seen[1].error, /not one of the options.*back-to-back; MATH 103; CSEN 301/);
    assert.equal(await ChatbotAction.countDocuments({ kind: 'examClashChoice' }), before);
    assert.equal((await clashCase()).choice, null);
  });

  it('asks for back-to-back only when the student confirms, then withdraws it the same way', SLOW, async () => {
    const answer = await propose('mona', 'propose_exam_clash_choice', { kind: 'midterm', courseCode: 'MATH 103', moveCourses: [], note: 'I prefer one morning' });
    const [card] = answer.cards;
    assert.equal(card.variant, 'examClashChoice');
    assert.equal(card.details.needsApproval, true);
    assert.equal(card.details.note, 'I prefer one morning');
    assert.match(seen[0].afterConfirming, /coordinator's approval/);
    assert.equal((await clashCase()).choice, null, 'nothing chosen before the click');

    const chosen = await confirm('mona', card.actionId);
    assert.equal(chosen.status, 200, chosen.text);
    assert.equal(chosen.body.card.status, 'done');
    assert.equal(chosen.body.card.result.status, 'Awaiting approval');
    assert.match(chosen.body.message.content, /waits for the coordinator's approval/);
    assert.equal((await clashCase()).choice.planId, 'back-to-back');

    const withdraw = await propose('mona', 'propose_exam_clash_withdraw', { kind: 'midterm', courseCode: 'CSEN 301' });
    assert.equal(withdraw.cards[0].variant, 'examClashWithdraw');
    assert.notEqual((await clashCase()).choice, null, 'still waiting before the click');
    const done = await confirm('mona', withdraw.cards[0].actionId);
    assert.equal(done.status, 200, done.text);
    assert.equal(done.body.card.result.status, 'Open');
    assert.equal((await clashCase()).choice, null);

    agentCalling([{ tool: 'propose_exam_clash_withdraw', input: { kind: 'midterm', courseCode: 'CSEN 301' } }]);
    await ask('mona', 'withdraw it again');
    assert.match(seen[0].error, /Only a back-to-back request waiting for approval can be withdrawn/);
  });

  it('arranges the alternate midterm on confirm, and the timetable shows it with its time', SLOW, async () => {
    outbox.length = 0;
    const answer = await propose('mona', 'propose_exam_clash_choice', { kind: 'midterm', courseCode: 'CSEN 301', moveCourses: ['math 103'] });
    const res = await confirm('mona', answer.cards[0].actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.result.status, 'Arranged');
    assert.match(res.body.message.content, /is arranged/);
    assert.ok(outbox.some((mail) => /Midterm clash arranged/.test(mail.subject)), 'the usual email');

    agentCalling([{ tool: 'get_my_exam_timetable', input: {} }, { tool: 'get_exam_clash_options', input: { kind: 'midterm', courseCode: 'MATH 103' } }]);
    await ask('mona', 'show my exams');
    const math = seen[0].exams.find((e) => e.course === 'MATH 103' && e.exam === 'Alternate midterm');
    assert.equal(math.date, F1);
    assert.equal(math.time, '10:00-12:00');
    assert.match(seen[1].note, /This clash is Arranged/);

    // A card proposed before the choice can't be confirmed into a second choice
    agentCalling([{ tool: 'propose_exam_clash_choice', input: { kind: 'midterm', courseCode: 'CSEN 301', moveCourses: [] } }]);
    await ask('mona', 'actually back-to-back');
    assert.match(seen[0].error, /This clash is Arranged/);
  });

  it('adds her arranged alternate midterm to Google Calendar at its own time', SLOW, async () => {
    const answer = await propose('mona', 'propose_exams_to_calendar', { courseCodes: ['MATH 103'] });
    assert.deepEqual(answer.cards[0].details.events.map((e) => `${e.title} ${e.date} ${e.startTime}`), [
      `MATH 103 Alternate midterm ${F1} 10:00`,
      `MATH 103 Final ${F1} 13:00`,
    ]);
  });
});
