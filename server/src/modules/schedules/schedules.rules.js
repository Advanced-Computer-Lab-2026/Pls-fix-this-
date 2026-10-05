// Rules: pure business functions with no database access

// req 31
export const canViewSchedule = (user, schedule) => {
  const isOwn = String(schedule.studentId) === String(user._id);

  if (['Administrator', 'Advisor', 'Coordinator'].includes(user.role)) {
    return true;
  } else if (user.role === 'Normal Student') {
    return isOwn && schedule.status === 'Processed';
  } else if (user.role === 'Advising Student') {
    return isOwn && (schedule.status === 'Processed' || schedule.status === 'ReadyForStudentReview');
  }
  return false;
};

// GUC teaching week (Friday is always off)
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

// '08:30' → 510 minutes (also used by slotsClash — keep only one copy)
const toMinutes = (time) => {
  const [hours, minutes] = time.split(':');
  return Number(hours) * 60 + Number(minutes);
};

// req 31 — group slots by day, each day sorted by start time
export const buildWeek = (slots) => {
  const week = {};
  for (const day of DAYS) {
    week[day] = [];
  }
  for (const slot of slots) {
    if (week[slot.day]) {
      week[slot.day].push(slot);
    }
  }
  for (const day of DAYS) {
    week[day].sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
  }
  return week;
};

// req 31 — days with no classes
export const daysOff = (slots) =>
  DAYS.filter((day) => !slots.some((slot) => slot.day === day));

// req 32 — total credit hours of a list of courses
export const totalCreditHours = (courses) => {
  return courses.reduce((sum, course) => sum + (course.creditHours || 0), 0);
};