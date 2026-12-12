// Tools: the student's Google Calendar (calendar-sync module), for every student who connected it on
// the My schedule page. get_my_google_calendar only reads (their main calendar and "GUC Schedule").
// propose_calendar_event checks a one-time event and shows it as a card under the answer: the
// assistant never adds anything. Only the student's click on the card's button adds it to the
// "GUC Schedule" calendar (POST /chatbot/actions/:actionId/confirm).
import { listMyEvents } from '../../calendar-sync/calendar-sync.service.js';
import { eventsRangeSchema, newEventSchema } from '../../calendar-sync/calendar-sync.validation.js';
import { MAX_RANGE_DAYS } from '../../calendar-sync/calendar-sync.rules.js';
import { actionCard, proposalForModel } from '../chatbot.rules.js';
import { proposeAction } from '../actions/index.js';
import { checked, withCard } from './common.js';

const DATE = { type: 'string', description: "A day as YYYY-MM-DD, worked out from today's date (e.g. 'tomorrow', 'next Tuesday')" };
const TIME = { type: 'string', description: "A time as HH:mm, 24-hour, Cairo time (e.g. '14:30')" };

export const calendarTools = [
  {
    name: 'get_my_google_calendar',
    description:
      `The student's own Google Calendar events from one day to another (both included, at most ${MAX_RANGE_DAYS} days): their main calendar ("Main") and the "GUC Schedule" calendar the website fills with their weekly classes (gucClass: true) and with events added from here. Each event: title, start and end in Cairo time ("YYYY-MM-DDTHH:mm", or just the date when allDay), location, calendar. Use it for "what's on my calendar this week?", "do I have anything on Thursday?", and with get_my_timetable for "am I free on Tuesday at 3?". If it says Google Calendar is not connected, or must be reconnected, tell the student to do that on the My schedule page.`,
    schema: {
      type: 'object',
      properties: { from: DATE, to: DATE },
      required: ['from', 'to'],
      additionalProperties: false,
    },
    maxItems: 80,
    async run({ user }, input = {}) {
      const { value, error } = checked(eventsRangeSchema, input);
      if (error) return { error };
      return listMyEvents(user.id, value);
    },
  },
  {
    name: 'propose_calendar_event',
    description:
      "Prepares a one-time event (a quiz, an exam, a meeting, a study session) for the student to add to the \"GUC Schedule\" calendar in their Google Calendar; it adds nothing. Events never repeat: if the student asks for a repeating event, say that only one-time events can be added. Use it only once you know the title, the day, the start time and the end time; if the end time is missing, ask for it, never guess it. A location and short notes are optional. An error says what to fix. On success a card with an \"Add to Google Calendar\" button appears under your answer, and only the student's click adds it.",
    schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: "A short title, e.g. 'CSEN 701 quiz 2'" },
        date: DATE,
        startTime: TIME,
        endTime: TIME,
        location: { type: 'string', description: "Where, e.g. 'C7.203' (optional)" },
        notes: { type: 'string', description: 'Short notes the student gave (optional)' },
      },
      required: ['title', 'date', 'startTime', 'endTime'],
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(newEventSchema, input);
      if (error) return { error };
      const action = await proposeAction(ctx, 'calendarEvent', value);
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
];
