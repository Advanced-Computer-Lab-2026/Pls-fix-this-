// Action: a one-time event in the student's Google Calendar, through the calendar-sync module's
// service. prepare checks it (connected, a day that is not over, an end after the start) without
// calling Google; execute adds it to the app's "GUC Schedule" calendar.
import { addEvent, checkNewEvent } from '../../calendar-sync/calendar-sync.service.js';

export const calendarEventAction = {
  kind: 'calendarEvent',

  // input: { title, date, startTime, endTime, location?, notes? }, already checked with
  // calendar-sync's newEventSchema -> { input, details } (details: what the card shows)
  async prepare(user, input, now) {
    const { details } = await checkNewEvent(user.id, input, now);
    return { input, details };
  },

  // Nothing is edited on the card: for another time or title, the student asks the assistant again
  withEdits: ({ input, details }) => ({ input, details }),

  async execute(user, input, now) {
    const { eventId, htmlLink } = await addEvent(user.id, input, now);
    return { result: { eventId, htmlLink } };
  },
};
