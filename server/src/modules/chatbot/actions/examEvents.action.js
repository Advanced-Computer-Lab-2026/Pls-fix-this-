// Action: the student's exams as one-time events in their Google Calendar, through the calendar-sync
// module's service. The events are built on the server from the exam timetable (tools/exams.tools.js),
// never typed by the model. prepare checks them (connected, no day over) without calling Google;
// execute adds them to the "GUC Schedule" calendar, skipping the exams already there.
import { addEvents, checkNewEvents } from '../../calendar-sync/calendar-sync.service.js';

// What the card shows of an event (the key stays in the input only)
const shown = ({ title, date, startTime, endTime, allDay, notes }) => ({
  title, date, ...(allDay ? { allDay: true } : { startTime, endTime }), ...(notes ? { notes } : {}),
});

export const examEventsAction = {
  kind: 'examEvents',

  // input: { events: [{ title, date, startTime?, endTime?, allDay?, notes?, key }] } -> { input, details }
  async prepare(user, input, now) {
    const { events, calendarName, timeZone } = await checkNewEvents(user.id, input.events, now);
    return { input, details: { events: events.map(shown), count: events.length, calendarName, timeZone } };
  },

  // Nothing is edited on the card: for other exams, the student asks the assistant again
  withEdits: ({ input, details }) => ({ input, details }),

  async execute(user, input, now) {
    const { added, skipped, htmlLink } = await addEvents(user.id, input.events, now);
    return { result: { added, skipped, htmlLink } };
  },
};
