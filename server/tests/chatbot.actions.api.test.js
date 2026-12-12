// The assistant's actions against Timeplex_test, with the real room-bookings and conversations
// services and a fake model: a tool prepares a study-room booking or a message to the advisor and
// shows it as a card, nothing is booked or sent until the student confirms on the card
// (POST /chatbot/actions/:actionId/confirm), and then it happens once, and the chat says so.
//   Omar 58-1001 and Ali 58-1003 are normal students, Mona 58-1002 is advising with Dr. Chat as
//   advisor, Laila 58-1004 is advising without an advisor. CSEN 401 Tutorial 7 meets in C7.203 in
//   slot 2 of the booking day; C7.212 is a staff room.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { emailsTo, mockResend } from './helpers/emailFixtures.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import Slot from '../src/modules/courseOfferings/slots.model.js';
import Room from '../src/modules/room-bookings/rooms.model.js';
import RoomBooking from '../src/modules/room-bookings/room-bookings.model.js';
import { Conversation, Message } from '../src/modules/conversations/conversations.model.js';
import ChatbotAction from '../src/modules/chatbot/chatbotAction.model.js';
import { allRooms, weekdayOf } from '../src/modules/room-bookings/room-bookings.rules.js';
import { cairoCalendarDate } from '../src/core/utils/cairoDate.js';
import { PROPOSAL_HOURS } from '../src/modules/chatbot/chatbot.rules.js';
import { runTool, toolsFor } from '../src/modules/chatbot/tools/index.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const DAY = 24 * 60 * 60 * 1000;

const users = {};
const tokens = {};
const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

// The first day from tomorrow that is not a Friday (bookable)
const today = cairoCalendarDate(new Date());
const plusDays = (n) => {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const DATE = [1, 2].map(plusDays).find((d) => weekdayOf(d) !== 'Fri');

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
const confirm = (who, actionId, body) =>
  api().post(`/api/chatbot/actions/${actionId}/confirm`).set(as(who)).send(body ?? {});
const dismiss = (who, actionId) => api().post(`/api/chatbot/actions/${actionId}/dismiss`).set(as(who));
const chatOf = (who, chatId) => api().get(`/api/chatbot/chats/${chatId}`).set(as(who));

// Asks for a booking and returns the answer's card (and the answer)
async function proposeBooking(who, { slot, room, classmateIds }) {
  agentCalling([{ tool: 'propose_room_booking', input: { date: DATE, slot, room, ...(classmateIds ? { classmateIds } : {}) } }]);
  const res = await ask(who, `book ${room} slot ${slot}`);
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.cards.length, 1, JSON.stringify(seen));
  return { card: res.body.cards[0], answer: res.body };
}

// The advisor's email is sent in the background, after the answer: wait for it a little
async function mailsTo(address, count) {
  for (let i = 0; i < 50 && emailsTo(address).length < count; i += 1) await new Promise((r) => setTimeout(r, 20));
  return emailsTo(address);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();

  const now = Date.now();
  const term = await AcademicTerm.create({
    academicYear: '2026/2027', season: 'Winter',
    startDate: new Date(now - 60 * DAY), endDate: new Date(now + 60 * DAY),
    teachingStartDate: new Date(now - 50 * DAY), teachingEndDate: new Date(now + 50 * DAY),
    registrationStartDate: new Date(now - 70 * DAY), registrationEndDate: new Date(now - 65 * DAY),
    advisingDeadline: new Date(now - 64 * DAY), swapDeadline: new Date(now - 64 * DAY),
  });
  const course = await Course.create({
    code: 'CSEN 401', name: 'Computer Programming Lab', major: 'CSEN', lectureHours: 2, tutorialHours: 2, labHours: 0,
    creditHours: 4, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'],
  });
  await Slot.create({
    offering: new mongoose.Types.ObjectId(), term: term._id, course: course._id, type: 'Tutorial', groupNumber: 7,
    lectureGroup: 1, day: weekdayOf(DATE), startTime: '10:00', endTime: '11:30', room: 'C7.203', maxCapacity: 25,
  });
  await Room.insertMany(allRooms().map((r) => ({ ...r, isStaffRoom: r.code === 'C7.212' })));

  users.advisor = await createUser('advisor', { fullName: 'Dr. Chat', gucEmail: 'dr.chat@guc.edu.eg', inAdvisingSystem: true });
  users.omar = await createUser('student', { fullName: 'Omar Hassan', studentId: '58-1001' });
  users.mona = await createUser('student', { fullName: 'Mona Adel', studentId: '58-1002', studentType: 'advising', advisorId: users.advisor._id });
  users.ali = await createUser('student', { fullName: 'Ali Samir', studentId: '58-1003' });
  users.laila = await createUser('student', { fullName: 'Laila Fawzy', studentId: '58-1004', studentType: 'advising' });
  users.sara = await createUser('student', { fullName: 'Sara Nabil', studentId: '58-1005' });
  for (const who of Object.keys(users)) tokens[who] = (await login(users[who])).accessToken;
  setRetrieverForTests(async () => []);
}, VERY_SLOW);

after(async () => {
  setAgentForTests(null);
  setRetrieverForTests(null);
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('booking a study room through the assistant', () => {
  let action; // Omar's booking of C7.201 in slot 2, with Ali
  let chatId;

  it('reads the bookable days and slots, then the free rooms of a slot', SLOW, async () => {
    agentCalling([
      { tool: 'find_free_rooms', input: {} },
      { tool: 'find_free_rooms', input: { date: DATE, slot: 2, part: 'C7', floor: 2 } },
    ]);
    const res = await ask('omar', 'is there a free room tomorrow in slot 2?');
    assert.equal(res.status, 200, res.text);
    const [options, slot] = seen;
    assert.equal(options.options.slots.length, 5);
    assert.ok(options.options.bookableDays.some((day) => day.endsWith(DATE)));
    assert.equal(options.availability, undefined);
    const free = slot.availability.freeRooms['C7 floor 2'].split(', ');
    assert.ok(free.includes('C7.201'));
    assert.ok(!free.includes('C7.203'), 'the room with a tutorial');
    assert.ok(!free.includes('C7.212'), 'the staff room');
    assert.deepEqual(slot.availability.roomCounts, { free: 10, withAClass: 1, bookedByOthers: 0, staffRooms: 1 });
    assert.deepEqual(res.body.cards, []);
  });

  it('prepares a booking as a card, and books nothing', SLOW, async () => {
    const { card, answer } = await proposeBooking('omar', { slot: 2, room: 'c7.201', classmateIds: ['58-1003'] });
    chatId = answer.chatId;
    assert.equal(card.type, 'action');
    assert.equal(card.variant, 'roomBooking');
    assert.equal(card.status, 'proposed');
    assert.deepEqual(card.details, {
      room: 'C7.201', building: 'C', part: 'C7', floor: 2, date: DATE, day: weekdayOf(DATE),
      period: 2, startTime: '10:00', endTime: '11:30', classmates: ['58-1003'],
    });
    assert.match(seen[0].notBookedYet, /Nothing is booked/);
    assert.equal(seen[0].for, 'you and 1 classmate (58-1003)');
    assert.equal(await RoomBooking.countDocuments(), 0);
    action = await ChatbotAction.findById(card.actionId).lean();
    assert.equal(String(action.chat), chatId, 'the proposal knows the chat its card is in');
    assert.equal(String(action.student), String(users.omar._id));
  });

  it("gives the model the reason when a booking can't be made, and saves no proposal", SLOW, async () => {
    const before = await ChatbotAction.countDocuments();
    agentCalling([
      { tool: 'propose_room_booking', input: { date: DATE, slot: 2, room: 'C7.203' } },
      { tool: 'propose_room_booking', input: { date: DATE, slot: 2, room: 'C7.212' } },
      { tool: 'propose_room_booking', input: { date: DATE, slot: 3, room: 'C7.201', classmateIds: ['58-0000'] } },
      { tool: 'propose_room_booking', input: { date: DATE, slot: 3, room: 'C7.201', classmateIds: ['58-1001'] } },
      { tool: 'propose_room_booking', input: { date: DATE, slot: 9, room: 'C7.201' } },
    ]);
    const res = await ask('omar', 'book C7.203');
    assert.deepEqual(res.body.cards, []);
    assert.match(seen[0].error, /CSEN 401 Tutorial 7/);
    assert.match(seen[1].error, /staff room/);
    assert.match(seen[2].error, /No active student has the ID 58-0000/);
    assert.match(seen[3].error, /do not add your own student ID/);
    assert.match(seen[4].error, /period/);
    assert.equal(await ChatbotAction.countDocuments(), before);
  });

  it("keeps another student's proposal private", SLOW, async () => {
    assertError(await confirm('ali', action._id), 404);
    assertError(await dismiss('ali', action._id), 404);
    assertError(await api().post(`/api/chatbot/actions/${action._id}/confirm`), 401);
    assertError(await api().post(`/api/chatbot/actions/${action._id}/confirm`).set(as('advisor')), 403);
    assertError(await confirm('omar', 'not-an-id'), 400);
  });

  it('books the room when the student confirms, once, and the chat says so', SLOW, async () => {
    const res = await confirm('omar', action._id);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'done');
    assert.equal(res.body.card.result.emailsSent, 2);
    assert.deepEqual(res.body.card.result.members.sort(), ['Ali Samir', 'Omar Hassan']);
    assert.match(res.body.message.content, /^Done: room \*\*C7\.201\*\* on .* slot 2 .* is booked for you and 1 classmate \(58-1003\)/);

    const booking = await RoomBooking.findOne({ room: 'C7.201', date: DATE, period: 2 }).lean();
    assert.equal(booking.status, 'Booked');
    assert.equal(String(booking.organizer), String(users.omar._id));
    assert.equal(booking.members.length, 2);
    assert.equal(emailsTo(users.ali.gucEmail).length, 1, 'the classmate got the confirmation');

    assertError(await confirm('omar', action._id), 409, /already booked/);
    assertError(await dismiss('omar', action._id), 409, /already booked/);
    assert.equal(await RoomBooking.countDocuments({ room: 'C7.201', date: DATE, period: 2 }), 1);

    const saved = await chatOf('omar', chatId);
    const messages = saved.body.messages;
    assert.equal(messages.at(-2).cards[0].status, 'done', 'the card in the chat shows it was booked');
    assert.equal(messages.at(-1).role, 'assistant');
    assert.equal(messages.at(-1).content, res.body.message.content);
  });

  it('tells the model about the proposal and the outcome in the next question of the chat', SLOW, async () => {
    agentCalling([], 'Yes, it is booked.');
    const res = await ask('omar', 'did it work?', chatId);
    assert.equal(res.status, 200, res.text);
    const text = history.map((message) => message.content).join('\n');
    assert.match(text, /\[A card under this answer proposed booking room C7\.201/);
    assert.match(text, /Done: room \*\*C7\.201\*\*/);
  });

  it('books once when the button is pressed twice at the same moment', SLOW, async () => {
    const { card } = await proposeBooking('mona', { slot: 3, room: 'C7.202' });
    const [first, second] = await Promise.all([confirm('mona', card.actionId), confirm('mona', card.actionId)]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
    assert.equal(await RoomBooking.countDocuments({ date: DATE, period: 3 }), 1);
  });

  it("fails with the room-bookings module's reason when the room was taken meanwhile", SLOW, async () => {
    const { card } = await proposeBooking('omar', { slot: 4, room: 'C7.205' });
    const taken = await api().post('/api/room-bookings').set(as('sara')).send({ date: DATE, period: 4, room: 'C7.205' });
    assert.equal(taken.status, 201, taken.text);

    const res = await confirm('omar', card.actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'failed');
    assert.match(res.body.card.error, /just booked by someone else/);
    assert.match(res.body.message.content, /did not go through: Room C7\.205 was just booked/);
    assertError(await confirm('omar', card.actionId), 409, /could not be done/);
  });

  it('can be discarded, and then not confirmed', SLOW, async () => {
    const { card, answer } = await proposeBooking('mona', { slot: 5, room: 'C7.206' });
    const res = await dismiss('mona', card.actionId);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'dismissed');
    assertError(await confirm('mona', card.actionId), 409, /discarded/);
    assert.equal(await RoomBooking.countDocuments({ date: DATE, period: 5 }), 0);
    const saved = await chatOf('mona', answer.chatId);
    assert.equal(saved.body.messages.at(-1).cards[0].status, 'dismissed');
  });

  it(`expires a proposal after ${PROPOSAL_HOURS} hours`, SLOW, async () => {
    const { card, answer } = await proposeBooking('ali', { slot: 5, room: 'C7.207' });
    await ChatbotAction.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(card.actionId) },
      { $set: { createdAt: new Date(Date.now() - (PROPOSAL_HOURS + 1) * 60 * 60 * 1000) } }
    );
    assertError(await confirm('ali', card.actionId), 409, /expired/);
    const saved = await chatOf('ali', answer.chatId);
    assert.equal(saved.body.messages.at(-1).cards[0].status, 'expired');
    assert.equal(await RoomBooking.countDocuments({ date: DATE, period: 5 }), 0);
  });
});

describe('messaging the advisor through the assistant', () => {
  let card;
  let chatId;
  const DRAFT = 'Dear Dr. Chat,\n\nI am ill and will miss our meeting on Sunday. Could we meet another day?\n\nBest regards,\nMona';

  it('is for advising students only', () => {
    assert.ok(toolsFor('advising').some((tool) => tool.name === 'draft_advisor_message'));
    assert.ok(!toolsFor('normal').some((tool) => tool.name === 'draft_advisor_message'));
  });

  it('shows the draft on a card, and sends nothing (the conversation is not even opened)', SLOW, async () => {
    agentCalling([{ tool: 'draft_advisor_message', input: { body: DRAFT } }]);
    const res = await ask('mona', "tell my advisor I'm sick and will miss Sunday's meeting");
    assert.equal(res.status, 200, res.text);
    chatId = res.body.chatId;
    [card] = res.body.cards;
    assert.equal(card.variant, 'advisorMessage');
    assert.equal(card.status, 'proposed');
    assert.deepEqual(card.details, { to: 'Dr. Chat', body: DRAFT });
    assert.equal(seen[0].to, 'Dr. Chat');
    assert.match(seen[0].notSentYet, /Nothing is sent/);
    assert.equal(await Message.countDocuments(), 0);
    assert.equal(await Conversation.countDocuments(), 0);
  });

  it('says why a student without an advisor cannot, and refuses an empty message', SLOW, async () => {
    agentCalling([
      { tool: 'draft_advisor_message', input: { body: 'Hello' } },
    ]);
    const res = await ask('laila', 'message my advisor');
    assert.deepEqual(res.body.cards, []);
    assert.match(seen[0].error, /no advisor assigned/);

    agentCalling([{ tool: 'draft_advisor_message', input: { body: '   ' } }]);
    await ask('mona', 'message my advisor');
    assert.match(seen[0].error, /cannot be empty/);
  });

  it('carries the draft to the model, so "make it shorter" can rewrite it', SLOW, async () => {
    agentCalling([], 'Sure.');
    await ask('mona', 'make it shorter', chatId);
    assert.match(history.at(-1).content, /\[A card under this answer showed a draft message to Dr\. Chat; not sent yet/);
    assert.ok(history.at(-1).content.includes('I am ill and will miss our meeting on Sunday.'));
  });

  it('refuses an edited text that is empty or too long', SLOW, async () => {
    assertError(await confirm('mona', card.actionId, { body: '' }), 400);
    assertError(await confirm('mona', card.actionId, { body: 'x'.repeat(2001) }), 400, /at most 2000/);
  });

  it('sends the text as edited on the card, once, and the advisor gets the usual email', SLOW, async () => {
    const edited = 'Dear Dr. Chat, I am ill and will miss Sunday. Mona';
    const res = await confirm('mona', card.actionId, { body: edited });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.card.status, 'done');
    assert.equal(res.body.card.details.body, edited);
    assert.match(res.body.message.content, /^Done: your message was sent to Dr\. Chat\./);

    const conversationId = res.body.card.result.conversationId;
    const thread = await api().get(`/api/conversations/${conversationId}/messages`).set(as('advisor'));
    assert.equal(thread.status, 200, thread.text);
    assert.equal(thread.body.messages.length, 1);
    assert.equal(thread.body.messages[0].body, edited);
    assert.equal(String(thread.body.messages[0].senderId), String(users.mona._id));
    const mails = await mailsTo('dr.chat@guc.edu.eg', 1);
    assert.equal(mails.length, 1);
    assert.doesNotMatch(mails[0].text, /ill/, 'the email never carries the message text');

    assertError(await confirm('mona', card.actionId), 409, /already sent/);
    assert.equal(await Message.countDocuments(), 1);
    const saved = await chatOf('mona', chatId);
    assert.equal(saved.body.messages.find((m) => m.cards?.length).cards[0].details.body, edited);

    // The next question's history says it was sent, with the text that was sent
    agentCalling([], 'Yes.');
    await ask('mona', 'was it sent?', chatId);
    const notes = history.map((message) => message.content).join('\n');
    assert.match(notes, /the student sent it from the card \(this is the text sent\):\nDear Dr\. Chat, I am ill and will miss Sunday\. Mona\]/);
    assert.match(notes, /Done: your message was sent to Dr\. Chat\./);
  });

  it('replaces the open draft when a new one is made in the same chat, so only one can be sent', SLOW, async () => {
    agentCalling([{ tool: 'draft_advisor_message', input: { body: 'Dear Dr. Chat, first version. Mona' } }]);
    const first = await ask('mona', 'tell my advisor I passed');
    const firstCard = first.body.cards[0];
    agentCalling([{ tool: 'draft_advisor_message', input: { body: 'Dear Dr. Chat, I passed. Mona' } }]);
    const second = await ask('mona', 'make it shorter', first.body.chatId);
    const secondCard = second.body.cards[0];

    assertError(await confirm('mona', firstCard.actionId), 409, /newer version replaced this one/);
    const saved = await chatOf('mona', first.body.chatId);
    const statuses = saved.body.messages.filter((m) => m.cards?.length).map((m) => m.cards[0].status);
    assert.deepEqual(statuses, ['replaced', 'proposed']);
    assert.equal((await confirm('mona', secondCard.actionId)).body.card.status, 'done');

    // A draft in another chat (another tab) is left alone
    agentCalling([{ tool: 'draft_advisor_message', input: { body: 'Dear Dr. Chat, other tab. Mona' } }]);
    const otherTab = await ask('mona', 'tell my advisor hello');
    agentCalling([{ tool: 'draft_advisor_message', input: { body: 'Dear Dr. Chat, again. Mona' } }]);
    await ask('mona', 'tell my advisor hello again');
    assert.equal((await ChatbotAction.findById(otherTab.body.cards[0].actionId).lean()).status, 'proposed');
  });
});
