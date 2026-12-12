// Exams: how kinds, times and clash states are written on screen
import { formatDay, time12 } from '../rooms/roomFormat.js';

export { formatDay, time12 };

export const KINDS = [
  { id: 'midterm', label: 'Midterms' },
  { id: 'final', label: 'Finals' },
  { id: 'makeup', label: 'Make-up finals' },
];

export const KIND_LABEL = { midterm: 'Midterm', final: 'Final', makeup: 'Make-up final' };

export const CASE_STATUS = {
  Open: { label: 'Choice needed', tone: 'danger' },
  'Awaiting approval': { label: 'Awaiting approval', tone: 'warning' },
  Arranged: { label: 'Arranged', tone: 'success' },
  Resolved: { label: 'Resolved', tone: 'neutral' },
};

export const ARRANGEMENT = {
  clash: { label: 'Clash', tone: 'danger' },
  pending: { label: 'Waiting for approval', tone: 'warning' },
  back_to_back: { label: 'Back-to-back', tone: 'accent' },
  alternate_midterm: { label: 'Alternate midterm', tone: 'accent' },
  makeup: { label: 'Make-up', tone: 'accent' },
};

export const HISTORY_LABEL = {
  opened: 'Clash found when the schedule was published',
  chosen: 'Chose',
  withdrawn: 'Withdrew the back-to-back request',
  approved: 'Approved back-to-back',
  rejected: 'Did not approve back-to-back',
  reminded: 'Reminder sent',
  resolved: 'Resolved',
  reopened: 'Opened again',
  updated: 'Arrangement moved with the schedule',
};

export const ROLE_LABEL = { student: 'Student', advisor: 'Advisor', coordinator: 'Coordinator', administrator: 'Administrator', system: 'System' };

// "09:00", "11:00" -> "9:00 AM – 11:00 AM"; no time (an alternate midterm, set on its final's day) -> ''
export const examTime = (e) => (e.startTime ? `${time12(e.startTime)} – ${time12(e.endTime)}` : '');

export const hours = (minutes) => `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;

export const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const examList = (exams) => exams.map((e) => e.courseCode).join(' and ');

// Days written as "2027-02-07" inside a sentence from the server -> "Sunday 7 Feb"
export const withDays = (text) => text.replace(/\d{4}-\d{2}-\d{2}/g, (date) => formatDay(date, true));
