// Rules: pure business functions with no database access

const STAFF_ROLES = ['administrator', 'advisor', 'coordinator'];

// Slot.type values (Team 3's Slot model) — change here if they spell them differently
export const SLOT_TYPES = { LECTURE: 'Lecture', TUTORIAL: 'Tutorial', LAB: 'Lab' };
export const LECTURE_GROUP_TYPES = [SLOT_TYPES.LECTURE];                  // req 28
export const TUTORIAL_GROUP_TYPES = [SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]; // req 28

// req 28
export const slotsClash = (a, b) =>
  a.day === b.day &&
  toMinutes(a.startTime) < toMinutes(b.endTime) &&
  toMinutes(b.startTime) < toMinutes(a.endTime);


export const findClashes = (slots) => {
  const clashes = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      if (slotsClash(slots[i], slots[j])) clashes.push([slots[i], slots[j]]);
    }
  }
  return clashes;
};

export const allOfType = (slots, types) => slots.every((slot) => types.includes(slot.type));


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

// GUC teaching week (Friday is always off); same spelling as Team 3's Slot.day
const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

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

// A slot's course id, whether slot.course is an id or a populated course
const courseKey = (slot) => String(slot.course?._id ?? slot.course);

// req 28 — courses in the tutorial group whose lecture is missing from the parent lecture group.
// coursesWithLectures: ids of courses that have lecture slots at all this term, so lab-only
// courses (e.g. CSEN 704, CHEMp 102) are not reported. Returns [] when everything is covered.
export const missingLectures = (tutorialSlots, lectureSlots, coursesWithLectures) => {
  const covered = new Set(lectureSlots.map(courseKey));
  const needLecture = new Set([...coursesWithLectures].map(String));
  const missing = new Set();
  for (const slot of tutorialSlots) {
    const course = courseKey(slot);
    if (needLecture.has(course) && !covered.has(course)) missing.add(course);
  }
  return [...missing];
};

// req 30 — why this student cannot join the lecture group, or null if they can.
// student: the User document; lectureGroup: { major, semester }
export const assignBlocker = (student, lectureGroup) => {
  if (student.role !== 'student') return 'is not a student';
  if (student.studentType !== 'normal') return 'is not a normal student';
  if (student.isActive === false) return 'has a deactivated account';
  if (student.major !== lectureGroup.major) {
    return `is in ${student.major}, but the group is for ${lectureGroup.major}`;
  }
  if (student.currentSemester !== lectureGroup.semester) {
    return `is in semester ${student.currentSemester}, but the group is for semester ${lectureGroup.semester}`;
  }
  return null;
};

// req 30 — remaining seats are computed, never stored (convention #5)
export const remainingSeats = (slot) => Math.max(0, slot.maxCapacity - slot.assignedCount);
export const hasFreeSeat = (slot) => remainingSeats(slot) > 0;

// reqs 33, 34 — course codes compared ignoring case and extra spaces ("csen  102" = "CSEN 102")
export const normalizeCourseCode = (code) => String(code).trim().replace(/\s+/g, ' ').toUpperCase();

// req 33 — the student's slots for one course
export const slotsForCourse = (slots, courseCode) => {
  const wanted = normalizeCourseCode(courseCode);
  return slots.filter((slot) => slot.courseCode && normalizeCourseCode(slot.courseCode) === wanted);
};

// req 33 — lectures first, then tutorials, then labs; each by group number, day and start time
const TYPE_ORDER = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB];
export const sortCourseSlots = (slots) =>
  [...slots].sort((a, b) =>
    TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
    a.groupNumber - b.groupNumber ||
    DAYS.indexOf(a.day) - DAYS.indexOf(b.day) ||
    toMinutes(a.startTime) - toMinutes(b.startTime));

// req 34 — the distinct course codes in a list of slots
export const courseCodeSet = (slots) =>
  new Set(slots.filter((slot) => slot.courseCode).map((slot) => normalizeCourseCode(slot.courseCode)));

// req 34 — exactly the same courses: nothing extra, nothing missing
export const sameCourseSet = (a, b) => {
  if (a.size !== b.size) return false;
  for (const code of a) {
    if (!b.has(code)) return false;
  }
  return true;
};

// reqs 31, 34 — the group label, e.g. "L1/T8"
export const groupLabel = (lectureGroupNum, tutorialNum) => `L${lectureGroupNum}/T${tutorialNum}`;