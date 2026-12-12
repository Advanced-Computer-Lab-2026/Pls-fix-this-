// The assistant's actions, pure parts (no database): the study-room views the model reads, the cards
// of proposals and their states, the outcome line added to the chat, the notes the model gets about
// earlier cards, and the prompt and guard wording around them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROPOSAL_HOURS,
  actionCard,
  actionIdsOf,
  actionOutcomeText,
  actionStatus,
  cardNote,
  dedupeCards,
  describeEventTime,
  freeRoomsForModel,
  isConfirmable,
  myBookingsForModel,
  notConfirmableReason,
  obviousOffTopic,
  proposalForModel,
  roomOptionsForModel,
  toolResultText,
  trimHistory,
  withLiveAction,
} from '../src/modules/chatbot/chatbot.rules.js';
import { buildSystemPrompt } from '../src/modules/chatbot/agent/systemPrompt.js';
import { TOPIC_GUARD_PROMPT } from '../src/modules/chatbot/agent/guardrails.js';

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-12T10:00:00Z');

const booking = {
  _id: 'a'.repeat(24),
  kind: 'roomBooking',
  status: 'proposed',
  createdAt: new Date(NOW.getTime() - HOUR),
  details: {
    room: 'C7.203', building: 'C', part: 'C7', floor: 2,
    date: '2026-12-13', day: 'Sun', period: 2, startTime: '10:00', endTime: '11:30',
    classmates: ['58-1001'],
  },
};
const draft = {
  _id: 'b'.repeat(24),
  kind: 'advisorMessage',
  status: 'proposed',
  createdAt: new Date(NOW.getTime() - HOUR),
  details: { to: 'Dr Hoda Samir', body: 'Dear Dr Hoda,\nI will miss Sunday.\nAli' },
};

describe('study rooms for the model', () => {
  it('gives the bookable days, the slots with their times, the buildings and the limits', () => {
    const view = roomOptionsForModel({
      today: '2026-12-12',
      days: [{ date: '2026-12-12', day: 'Sat' }, { date: '2026-12-13', day: 'Sun' }],
      periods: [{ number: 1, startTime: '08:30', endTime: '10:00' }],
      buildings: [{ building: 'C', parts: [{ part: 'C2', floors: [1] }, { part: 'C7', floors: [2] }] }],
      limits: { maxDaysAhead: 7, maxBookingsPerDay: 2, maxGroupSize: 8 },
    });
    assert.deepEqual(view.bookableDays, ['Sat 2026-12-12', 'Sun 2026-12-13']);
    assert.deepEqual(view.slots, [{ slot: 1, time: '08:30–10:00' }]);
    assert.deepEqual(view.buildings, ['Building C: parts C2, C7']);
    assert.equal(view.limits.maxGroupSize, '8 students, the student included');
  });

  it('lists only the free rooms, one line per part and floor, with the counts', () => {
    const view = freeRoomsForModel({
      date: '2026-12-13', day: 'Sun', period: 2, startTime: '10:00', endTime: '11:30',
      canBook: true, blockers: [], myBooking: null,
      summary: { free: 3, class: 1, booked: 1, staff: 1 },
      rooms: [
        { code: 'C7.201', part: 'C7', floor: 2, status: 'free' },
        { code: 'C7.202', part: 'C7', floor: 2, status: 'class', reason: 'CSEN 401' },
        { code: 'C7.203', part: 'C7', floor: 2, status: 'free' },
        { code: 'C7.204', part: 'C7', floor: 2, status: 'booked' },
        { code: 'D4.101', part: 'D4', floor: 1, status: 'free' },
        { code: 'D4.102', part: 'D4', floor: 1, status: 'staff' },
      ],
    });
    assert.deepEqual(view.freeRooms, { 'C7 floor 2': 'C7.201, C7.203', 'D4 floor 1': 'D4.101' });
    assert.deepEqual(view.roomCounts, { free: 3, withAClass: 1, bookedByOthers: 1, staffRooms: 1 });
    assert.equal(view.time, '10:00–11:30');
    assert.equal(view.cannotBookBecause, undefined);
  });

  it("says why a slot can't be booked, and the room the student already has in it", () => {
    const view = freeRoomsForModel({
      date: '2026-12-13', day: 'Sun', period: 2, startTime: '10:00', endTime: '11:30',
      canBook: false, blockers: ['You already booked C2.101 in this slot'], myBooking: 'C2.101', summary: null, rooms: [],
    });
    assert.equal(view.canBook, false);
    assert.deepEqual(view.cannotBookBecause, ['You already booked C2.101 in this slot']);
    assert.equal(view.youAlreadyBookedInThisSlot, 'C2.101');
    assert.deepEqual(view.freeRooms, {});
  });

  it("names the classmates of the student's bookings, never the student", () => {
    const view = myBookingsForModel([
      {
        room: 'C7.203', date: '2026-12-13', period: 2, startTime: '10:00', endTime: '11:30', isOrganizer: true,
        organizer: { id: 'me', fullName: 'Ali Hassan' },
        members: [{ id: 'me', fullName: 'Ali Hassan' }, { id: 'x', fullName: 'Mona Adel' }],
      },
    ], 'me');
    assert.deepEqual(view.upcoming, [{ room: 'C7.203', when: 'Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM)', bookedBy: 'you', groupSize: 2, withClassmates: ['Mona Adel'] }]);
    assert.match(myBookingsForModel([], 'me').note, /No upcoming/);
  });
});

describe('proposals and their cards', () => {
  it('is confirmable only while proposed and younger than PROPOSAL_HOURS', () => {
    assert.equal(actionStatus(booking, NOW), 'proposed');
    assert.ok(isConfirmable(booking, NOW));
    const old = { ...booking, createdAt: new Date(NOW.getTime() - (PROPOSAL_HOURS + 1) * HOUR) };
    assert.equal(actionStatus(old, NOW), 'expired');
    assert.ok(!isConfirmable(old, NOW));
    assert.equal(actionStatus(null, NOW), 'expired');
    for (const status of ['running', 'done', 'failed', 'dismissed']) assert.ok(!isConfirmable({ ...booking, status }, NOW), status);
  });

  it("says why an action can't be confirmed any more", () => {
    assert.equal(notConfirmableReason(booking, NOW), null);
    assert.match(notConfirmableReason({ ...booking, status: 'done' }, NOW), /already booked/);
    assert.match(notConfirmableReason({ ...draft, status: 'done' }, NOW), /already sent/);
    assert.match(notConfirmableReason({ ...booking, status: 'dismissed' }, NOW), /discarded/);
    assert.match(notConfirmableReason(null, NOW), /expired/);
  });

  it('draws a card with the action id, its status and details, and the result or error once known', () => {
    assert.deepEqual(actionCard(booking, NOW), {
      type: 'action', variant: 'roomBooking', actionId: 'a'.repeat(24), status: 'proposed', details: booking.details,
    });
    const failed = actionCard({ ...booking, status: 'failed', error: 'Room taken', errorDetails: ['a', 'b'] }, NOW);
    assert.equal(failed.error, 'Room taken');
    assert.deepEqual(failed.errorDetails, ['a', 'b']);
    assert.deepEqual(actionCard({ ...draft, status: 'done', result: { conversationId: 'c' } }, NOW).result, { conversationId: 'c' });
  });

  it("shows a saved card with its action's live state, and an action that is gone as expired", () => {
    const saved = actionCard(booking, NOW);
    const live = new Map([[String(booking._id), { ...booking, status: 'done', result: { emailsSent: 2 } }]]);
    assert.equal(withLiveAction(saved, live, NOW).status, 'done');
    assert.equal(withLiveAction(saved, new Map(), NOW).status, 'expired');
    const plan = { type: 'livingPlan', variant: 'current' };
    assert.equal(withLiveAction(plan, live, NOW), plan);
    assert.deepEqual(actionIdsOf([{ cards: [plan, saved] }, { role: 'user' }, { cards: [actionCard(draft, NOW)] }]), ['a'.repeat(24), 'b'.repeat(24)]);
  });

  it('keeps the last proposal of each kind in one answer', () => {
    const first = actionCard({ ...booking, _id: '1'.repeat(24) }, NOW);
    const second = actionCard({ ...booking, _id: '2'.repeat(24) }, NOW);
    assert.deepEqual(dedupeCards([first, actionCard(draft, NOW), second]).map((card) => card.actionId), ['b'.repeat(24), '2'.repeat(24)]);
  });

  it("tells the model what the card holds and that nothing happened yet, without the card's ids", () => {
    const forBooking = proposalForModel(booking);
    assert.equal(forBooking.room, 'C7.203');
    assert.equal(forBooking.for, 'you and 1 classmate (58-1001)');
    assert.match(forBooking.notBookedYet, /never say the room is booked/);
    const forDraft = proposalForModel(draft);
    assert.equal(forDraft.to, 'Dr Hoda Samir');
    assert.match(forDraft.notSentYet, /never say it was sent/);
    assert.doesNotMatch(toolResultText(forDraft), /a{24}|b{24}/);
  });
});

describe('the chat after a card', () => {
  it('says what happened in fixed words', () => {
    assert.equal(
      actionOutcomeText({ ...booking, status: 'done' }),
      'Done: room **C7.203** on Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM) is booked for you and 1 classmate (58-1001). Everyone in the group gets a confirmation email.'
    );
    assert.equal(
      actionOutcomeText({ ...booking, status: 'done', details: { ...booking.details, classmates: [] } }),
      'Done: room **C7.203** on Sun 13 Dec 2026, slot 2 (10:00 AM - 11:30 AM) is booked for you. You get a confirmation email.'
    );
    assert.match(actionOutcomeText({ ...booking, status: 'failed', error: 'Room C7.203 was just booked by someone else' }), /did not go through: Room C7\.203 was just booked/);
    assert.match(actionOutcomeText({ ...draft, status: 'done' }), /^Done: your message was sent to Dr Hoda Samir\./);
    assert.match(actionOutcomeText({ ...draft, status: 'failed', error: 'This account is deactivated' }), /was not sent: This account is deactivated/);
  });

  it("reminds the model of an earlier proposal, so 'make it shorter' builds on the draft", () => {
    const history = trimHistory([
      { role: 'user', content: 'tell my advisor I will miss Sunday' },
      { role: 'assistant', content: 'Here is a draft.', cards: [actionCard(draft, NOW), { type: 'livingPlan' }] },
      { role: 'assistant', content: 'Plain answer', links: [] },
    ]);
    assert.equal(history[0].content, 'tell my advisor I will miss Sunday');
    assert.match(history[1].content, /^Here is a draft\.\n\n\[A card under this answer showed a draft message to Dr Hoda Samir; not sent yet/);
    assert.match(history[1].content, /I will miss Sunday\.\nAli\]$/);
    assert.equal(history[2].content, 'Plain answer');
    assert.match(cardNote(actionCard(booking, NOW)), /booking room C7\.203 on Sun 13 Dec 2026, slot 2 .* not booked yet: only the student can confirm it/);
    assert.equal(cardNote({ type: 'livingPlan' }), null);
  });

  it('says in the note what became of the card: sent (with the text sent), booked, failed, replaced', () => {
    const sent = cardNote(actionCard({ ...draft, status: 'done', details: { ...draft.details, body: 'Edited text' } }, NOW));
    assert.match(sent, /the student sent it from the card \(this is the text sent\):\nEdited text\]$/);
    assert.match(cardNote(actionCard({ ...booking, status: 'done' }, NOW)), /the student confirmed it on the card, and it is booked/);
    assert.match(cardNote(actionCard({ ...booking, status: 'failed', error: 'Room taken' }, NOW)), /could not be booked \(Room taken\)/);
    assert.match(cardNote(actionCard({ ...draft, status: 'replaced' }, NOW)), /replaced by a newer draft: not sent/);
    assert.match(cardNote({ ...actionCard(booking, NOW), status: 'expired' }), /expired: not booked/);
    assert.match(notConfirmableReason({ ...draft, status: 'replaced' }, NOW), /newer version replaced this one/);
  });
});

describe('a Google Calendar event', () => {
  const event = {
    _id: 'c'.repeat(24),
    kind: 'calendarEvent',
    status: 'proposed',
    createdAt: new Date(NOW.getTime() - HOUR),
    details: {
      title: 'CSEN 701 quiz 2', date: '2026-12-17', startTime: '10:00', endTime: '11:00',
      location: 'C7.203', calendarName: 'GUC Schedule', timeZone: 'Africa/Cairo',
    },
  };

  it('says the day and the times in Cairo time', () => {
    assert.match(describeEventTime(event.details), /^Thursday,? 17 December 2026, 10:00-11:00 \(Cairo time\)$/);
  });

  it("tells the model what the card holds and that nothing was added yet, without the card's ids", () => {
    const forModel = proposalForModel(event);
    assert.equal(forModel.title, 'CSEN 701 quiz 2');
    assert.equal(forModel.where, 'C7.203');
    assert.equal(forModel.calendar, 'GUC Schedule');
    assert.match(forModel.prepared, /one-time/);
    assert.match(forModel.notAddedYet, /never say it was added/);
    assert.doesNotMatch(toolResultText(forModel), /c{24}/);
  });

  it('says what happened in fixed words, and notes it for the model', () => {
    assert.match(actionOutcomeText({ ...event, status: 'done' }), /^Done: \*\*CSEN 701 quiz 2\*\* on Thursday,? 17 December 2026, 10:00-11:00 \(Cairo time\) was added to the "GUC Schedule" calendar/);
    assert.match(actionOutcomeText({ ...event, status: 'failed', error: 'Google Calendar is not connected' }), /was not added to your Google Calendar: Google Calendar is not connected/);
    assert.match(cardNote(actionCard(event, NOW)), /proposed adding "CSEN 701 quiz 2" on .*; not added yet: only the student can add it/);
    assert.match(cardNote(actionCard({ ...event, status: 'done' }, NOW)), /it is in their Google Calendar/);
    assert.match(notConfirmableReason({ ...event, status: 'done' }, NOW), /already added to your Google Calendar/);
  });
});

describe('the prompt and the guards', () => {
  const profile = (studentType) => ({
    studentType, fullName: 'Ali Hassan', currentSemester: 5, academicStanding: 'good_standing',
    assignedAdvisor: studentType === 'advising' ? { fullName: 'Hoda Samir', gucEmail: 'h@guc.edu.eg' } : null,
  });

  it('tells both student types they prepare room bookings, and only advising students messages to an advisor', () => {
    const normal = buildSystemPrompt({ profile: profile('normal'), pages: [] });
    const advising = buildSystemPrompt({ profile: profile('advising'), pages: [] });
    for (const prompt of [normal, advising]) {
      assert.match(prompt, /You never act yourself/);
      assert.match(prompt, /propose_room_booking/);
      assert.match(prompt, /Never say the room is booked/);
    }
    assert.match(advising, /draft_advisor_message/);
    assert.doesNotMatch(normal, /draft_advisor_message|Messages to the advisor/);
  });

  it('tells both student types about the Google Calendar: read it, add one-time events by the card only', () => {
    for (const prompt of [buildSystemPrompt({ profile: profile('normal'), pages: [] }), buildSystemPrompt({ profile: profile('advising'), pages: [] })]) {
      assert.match(prompt, /get_my_google_calendar/);
      assert.match(prompt, /propose_calendar_event/);
      assert.match(prompt, /never guess an end time/);
      assert.match(prompt, /only add one-time events and ask whether to add just the first one/);
      assert.match(prompt, /Never say it was added/);
    }
    assert.match(TOPIC_GUARD_PROMPT, /their own Google Calendar/);
  });

  it('lets study rooms and messages to the advisor through the topic check', () => {
    assert.match(TOPIC_GUARD_PROMPT, /study rooms: which rooms are free/);
    assert.match(TOPIC_GUARD_PROMPT, /message to their advisor/);
    assert.doesNotMatch(TOPIC_GUARD_PROMPT, /handle: rooms/);
  });

  it('never refuses a room booking by the rules alone, even with numbers in it', () => {
    for (const question of ['book a room for 3 + 1 people tomorrow', 'e7gezly 2a3a bokra slot 2', 'احجز قاعة بكرة 2 + 3', 'send this message to my advisor: 2 + 2']) {
      assert.equal(obviousOffTopic(question), null, question);
    }
  });
});
