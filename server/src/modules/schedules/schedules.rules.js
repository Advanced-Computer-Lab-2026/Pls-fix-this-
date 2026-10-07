// Rules: pure business functions with no database access

const STAFF_ROLES = ['administrator', 'advisor', 'coordinator'];

// req 31 — viewer = { id, role, studentType } (studentType: 'normal' | 'advising', students only)
export const canViewSchedule = (viewer, schedule) => {
  if (STAFF_ROLES.includes(viewer.role)) return true;
  if (viewer.role !== 'student') return false;

  const isOwn = String(schedule.student) === String(viewer.id);
  if (!isOwn) return false;

  if (viewer.studentType === 'normal') {
    return schedule.status === 'Processed';
  }
  if (viewer.studentType === 'advising') {
    return schedule.status === 'Processed' || schedule.status === 'Ready for Student Review';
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