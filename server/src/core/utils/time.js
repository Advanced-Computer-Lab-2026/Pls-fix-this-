// Time helpers shared by every module that works with weekly slots
// Generic plumbing, no GUC rules: Team 3 builds room/instructor clashes on top,
// Team 4 builds student-timetable clashes on top.

// "HH:MM" in 24-hour format, e.g. "08:30", "13:45"
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// "08:30" -> 510 (minutes since midnight), so times can be compared as numbers
export function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// True if two weekly time ranges are on the same day and overlap
// a and b look like { day: 'Sat', startTime: '08:30', endTime: '10:00' }
// Back-to-back is not an overlap: 08:30-10:00 and 10:00-11:30 are fine
export function timesOverlap(a, b) {
  return (
    a.day === b.day &&
    toMinutes(a.startTime) < toMinutes(b.endTime) &&
    toMinutes(b.startTime) < toMinutes(a.endTime)
  );
}
