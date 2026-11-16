// How a slot is written in lists and dialogs. Pure.

// "Tutorial 3 · Sun 10:00–11:30 · C7.203", or a note when the slot was deleted since
export function slotText(slot) {
  if (!slot) return '—';
  if (slot.removed) return 'Slot no longer exists';
  return [`${slot.type} ${slot.groupNumber}`, `${slot.day} ${slot.startTime}–${slot.endTime}`, slot.room].filter(Boolean).join(' · ');
}

import { departmentOfCode } from './departments.js';

// The department a course belongs to, from its code: "CSIS 402" -> "CSEN", "DE 202" -> "Humanities"
export function departmentOf(code = '') {
  return departmentOfCode(code).name;
}

// The courses of a schedule grouped by department, the department with the most courses first
// (then by name), each course list in code order (from Lina's design):
//   -> [{ department: 'CSEN', courses: [...], creditHours: 10 }]
export function groupByDepartment(courses = []) {
  const groups = new Map();
  for (const course of [...courses].sort((a, b) => a.code.localeCompare(b.code))) {
    const department = departmentOf(course.code);
    if (!groups.has(department)) groups.set(department, { department, courses: [], creditHours: 0 });
    const group = groups.get(department);
    group.courses.push(course);
    group.creditHours += course.creditHours ?? 0;
  }
  return [...groups.values()].sort((a, b) => b.courses.length - a.courses.length || a.department.localeCompare(b.department));
}
