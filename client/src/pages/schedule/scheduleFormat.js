// Pure helpers for the student's schedule pages: API values in, what to show out.

// "CSEN 102" -> "CSEN": the letters a course code starts with name its department
export function departmentOf(code = '') {
  return /^[A-Za-z]+/.exec(code.trim())?.[0].toUpperCase() ?? 'Other';
}

// The courses of a schedule grouped by department, the department with the most courses first
// (then by name), each course list in code order:
//   → [{ department: 'CSEN', courses: [...], creditHours: 10 }]
export function groupByDepartment(courses = []) {
  const groups = new Map();
  for (const course of [...courses].sort((a, b) => a.code.localeCompare(b.code))) {
    const department = departmentOf(course.code);
    if (!groups.has(department)) groups.set(department, { department, courses: [], creditHours: 0 });
    const group = groups.get(department);
    group.courses.push(course);
    group.creditHours += course.creditHours ?? 0;
  }
  return [...groups.values()].sort(
    (a, b) => b.courses.length - a.courses.length || a.department.localeCompare(b.department)
  );
}

// The six GUC teaching days, for counting days on campus
const TEACHING_DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];

// Swap groups: what moving to another group's week would change for the student.
// A class "moves" when the other week has no class of the same course and type at the same
// day and time. Days on campus are the teaching days with at least one class.
//   → { moved: 4, total: 4, daysNow: 4, daysThen: 3 }
export function compareWeeks(mySlots = [], otherSlots = []) {
  const at = (slot) => `${slot.courseCode}|${slot.type}|${slot.day}|${slot.startTime}`;
  const mine = new Set(mySlots.map(at));
  const daysOn = (slots) => TEACHING_DAYS.filter((day) => slots.some((slot) => slot.day === day)).length;
  return {
    moved: otherSlots.filter((slot) => !mine.has(at(slot))).length,
    total: otherSlots.length,
    daysNow: daysOn(mySlots),
    daysThen: daysOn(otherSlots),
  };
}
