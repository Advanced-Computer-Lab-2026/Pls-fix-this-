// What the template screens know about standard schedule templates: allowed values, how a slot and
// a group are shown, and how the builder's choices become slot ids. Pure data and helpers, no React.
import { DAYS } from '../../components/schedule/WeeklySchedule.jsx';

export const MAJORS = ['CSEN', 'DMET'];
export const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);

export const GROUP_STATUSES = {
  Draft: { label: 'Draft', tone: 'neutral' },
  Published: { label: 'Published', tone: 'success' },
};

const dayIndex = (slot) => DAYS.findIndex((day) => day.key === slot.day);
const byWeek = (a, b) => dayIndex(a) - dayIndex(b) || a.startTime.localeCompare(b.startTime);

// "Sun 08:15–09:45 C7.201"
export const meetingText = (slot) => `${slot.day} ${slot.startTime}–${slot.endTime} ${slot.room}`;

// The list's query (?termId=&major=&semester=) as a string, carried through the builder's links
export const scopeSearch = ({ termId, major, semester }) => `?${new URLSearchParams({ termId, major, semester })}`;

// ---------- the builder ----------
// The server takes whole groups only (every weekly meeting of a group) and one group per course
// and type, so the builder chooses a group per course and type, never single slots.

export const pickKey = (slot) => `${slot.courseCode}|${slot.type}`;

// Slots -> one entry per course: { courseCode, courseName, types: { Lecture: [group, ...], ... } }
// where a group is { groupNumber, lectureGroup, slots, seats }
export function coursesOf(slots) {
  const courses = new Map();
  for (const slot of slots) {
    if (!courses.has(slot.courseCode)) courses.set(slot.courseCode, { courseCode: slot.courseCode, courseName: slot.courseName, types: {} });
    const groups = (courses.get(slot.courseCode).types[slot.type] ??= []);
    let group = groups.find((entry) => entry.groupNumber === slot.groupNumber);
    if (!group) groups.push((group = { groupNumber: slot.groupNumber, lectureGroup: slot.lectureGroup, slots: [] }));
    group.slots.push(slot);
  }
  const list = [...courses.values()].sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  for (const course of list) {
    for (const groups of Object.values(course.types)) {
      groups.sort((a, b) => a.groupNumber - b.groupNumber);
      for (const group of groups) {
        group.slots.sort(byWeek);
        // a student needs a seat in every meeting of the group
        const seats = group.slots.map((slot) => slot.remainingCapacity).filter((n) => n != null);
        group.seats = seats.length ? Math.min(...seats) : null;
      }
    }
  }
  return list;
}

// "Group 2 · Mon 08:15–09:45 C7.201 · 25 seats left"
export const groupText = (group) =>
  `Group ${group.groupNumber} · ${group.slots.map(meetingText).join(' + ')}${group.seats == null ? '' : ` · ${group.seats} seat${group.seats === 1 ? '' : 's'} left`}`;

// The choices ({ 'CSEN 501|Tutorial': '2' }) a group's current slots stand for
export const picksOf = (slots) => Object.fromEntries(slots.map((slot) => [pickKey(slot), String(slot.groupNumber)]));

// The chosen groups' slots, out of everything that can be chosen
export const pickedSlots = (slots, picks) => slots.filter((slot) => picks[pickKey(slot)] === String(slot.groupNumber));

export const sameIds = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

// ---------- helping the coordinator choose ----------

// Two meetings clash when they share a day and a start time (every GUC period starts at a fixed time)
const sameTime = (a, b) => a.day === b.day && a.startTime === b.startTime;

// The first of `others` a group's meetings would collide with, or null
export const clashOf = (group, others) => {
  for (const slot of group.slots) {
    const hit = others.find((other) => other.slotId !== slot.slotId && sameTime(slot, other));
    if (hit) return hit;
  }
  return null;
};

// "CSEN 301 Lecture 1": how a clashing meeting is named on a card
export const slotLabel = (slot) => `${slot.courseCode} ${slot.type} ${slot.groupNumber}`;

// Fills every course and type nobody has chosen yet with its first group that has seats left and
// clashes with nothing chosen so far (fixed: meetings the group always has, e.g. a tutorial group's
// lectures). Choices already made are kept. Returns { picks, unplaced: ['CSEN 501 Lab', ...] }.
export function autoPick(courses, types, picks, fixed = []) {
  const next = { ...picks };
  const chosen = [...fixed];
  const unplaced = [];
  // What is already chosen counts first, so new choices work around it
  for (const course of courses) {
    for (const type of types) {
      const group = course.types[type]?.find((entry) => String(entry.groupNumber) === next[pickKey({ courseCode: course.courseCode, type })]);
      if (group) chosen.push(...group.slots);
    }
  }
  for (const course of courses) {
    for (const type of types) {
      const key = pickKey({ courseCode: course.courseCode, type });
      if (!course.types[type] || next[key]) continue;
      const group = course.types[type].find((entry) => entry.seats !== 0 && !clashOf(entry, chosen));
      if (group) {
        next[key] = String(group.groupNumber);
        chosen.push(...group.slots);
      } else {
        unplaced.push(`${course.courseCode} ${type}`);
      }
    }
  }
  return { picks: next, unplaced };
}

// What the group is called: "Lecture group 2", or "L2/T5" for a tutorial group under it
export const groupName = (isLecture, lectureGroupNum, number) => (isLecture ? `Lecture group ${number}` : `L${lectureGroupNum}/T${number}`);
