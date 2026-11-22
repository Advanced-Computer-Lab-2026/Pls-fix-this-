// Rules: pure business functions with no database access
import { GUC_SLOTS } from '../courseOfferings/courseOfferings.rules.js';

// GUC teaching week; Friday is never a teaching day. Full names are kept for readability;
// they are in the same order as Team 3's slot days (Sat, Sun, ... Thu).
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
// Team 3's numbered GUC slots of a teaching day (1-5)
export const SLOTS = GUC_SLOTS.map((slot) => slot.number);

// The preference sections; each one is ranked on its own (priority 1, 2, 3... inside the section).
// kind: what one item holds. legacyType: the item type used by the old single-list format.
export const SECTIONS = {
  preferredDays: { kind: 'day', legacyType: 'preferDay', label: (i) => `Preferred day: ${i.day}` },
  avoidedDays: { kind: 'day', legacyType: 'avoidDay', label: (i) => `Avoided day: ${i.day}` },
  daysOff: { kind: 'day', legacyType: 'dayOff', label: (i) => `Desired day off: ${i.day}` },
  preferredTimes: { kind: 'slots', legacyType: 'preferSlots', label: (i) => `Prefer ${describeSlots(i)}` },
  avoidedTimes: { kind: 'slots', legacyType: 'avoidSlots', label: (i) => `Avoid ${describeSlots(i)}` },
  preferredGroups: { kind: 'group', legacyType: 'preferGroup', label: (i) => `Preferred group: ${i.group}` },
};
export const SECTION_KEYS = Object.keys(SECTIONS);

// Section pairs a student fills only one of: [preferred, avoided, what they hold]. Times are not
// here: a student may prefer some periods and avoid others, just never the same period both ways.
export const EITHER_OR = [['preferredDays', 'avoidedDays', 'days']];

// The single periods ("Sunday|2") a time item covers; an item without a day covers every day
const periodsOf = (item) =>
  (item.day ? [item.day] : DAYS).flatMap((day) =>
    SLOTS.filter((s) => s >= item.fromSlot && s <= item.toSlot).map((slot) => `${day}|${slot}`)
  );

export const MAX_NOTE_LENGTH = 500;

export const ROLES = { STUDENT: 'student', ADVISOR: 'advisor', COORDINATOR: 'coordinator' };
export const ADVISING_STUDENT_TYPE = 'advising';

// Shown with every response: preferences are wishes, not guarantees (req 57)
export const DISCLAIMER =
  'Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, ' +
  'capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.';

// Shown to Advisors / Coordinators when a student submitted nothing (req 58)
export const NO_PREFERENCES_MESSAGE = 'No preferences submitted for this term; a schedule can still be created.';

// Preferences are submitted only for the term running now (between its start and end dates)
export function isCurrentTerm(term, now = new Date()) {
  const n = now.getTime();
  return n >= new Date(term.startDate).getTime() && n <= new Date(term.endDate).getTime();
}

export function isAdvisingStudent(user) {
  return user?.role === ROLES.STUDENT && user.studentType === ADVISING_STUDENT_TYPE;
}

// Req 58: Advisors and Coordinators see any advising student. Reqs 50-53 let every Advisor
// open students assigned to other Advisors, so the assigned Advisor is not checked here.
export function canViewStudentPreferences(user, student) {
  if (!user || !isAdvisingStudent(student)) return false;
  return user.role === ROLES.ADVISOR || user.role === ROLES.COORDINATOR;
}

// The published tutorial groups of a lecture-group template, as the student picks them:
// [{ group: 3, lectureGroup: 1 }, ...] sorted by group number
export function publishedGroups(lectureGroups) {
  return lectureGroups
    .flatMap((lectureGroup) =>
      lectureGroup.tutorialGroups
        .filter((group) => group.status === 'Published')
        .map((group) => ({ group: group.tutorialNum, lectureGroup: lectureGroup.lectureGroupNum }))
    )
    .sort((a, b) => a.group - b.group);
}

// Preferred group numbers that are not among the groups that exist, without repeats, in order
export function findUnknownGroups(preferredGroups, groupNumbers) {
  const existing = new Set(groupNumbers);
  return [...new Set(preferredGroups.map((item) => item.group))].filter((group) => !existing.has(group));
}

// --- Sections ----------------------------------------------------------------

function describeSlots(item) {
  const range = item.fromSlot === item.toSlot ? `slot ${item.fromSlot}` : `slots ${item.fromSlot}-${item.toSlot}`;
  return `${range} ${item.day ? `on ${item.day}` : 'on every day'}`;
}

// Readable wording of one item, e.g. "Avoid slots 4-5 on Thursday"
export function describePreference(sectionKey, item) {
  return SECTIONS[sectionKey].label(item);
}

// The value an item holds, without its priority (used to spot duplicates)
function itemValue(kind, item) {
  if (kind === 'day') return { day: item.day };
  if (kind === 'slots') return { fromSlot: item.fromSlot, toSlot: item.toSlot, day: item.day ?? null };
  return { group: item.group };
}

// Keeps only the fields each item needs, sorted by priority; missing sections become []
export function normalizeSections(input = {}) {
  const sections = {};
  for (const key of SECTION_KEYS) {
    const { kind } = SECTIONS[key];
    sections[key] = (input[key] ?? [])
      .map((item) => ({ priority: item.priority, ...itemValue(kind, item) }))
      .sort((a, b) => a.priority - b.priority);
  }
  return sections;
}

// Converts the old single-list format (position = priority across all types) into sections,
// keeping each type's relative order as its priority inside the section
export function sectionsFromLegacy(list = []) {
  const input = {};
  for (const key of SECTION_KEYS) {
    input[key] = list
      .filter((item) => item.type === SECTIONS[key].legacyType)
      .map((item, i) => ({ ...item, priority: i + 1 }));
  }
  return normalizeSections(input);
}

// Checks normalized, shape-valid sections; returns error messages (empty = valid)
export function findPreferenceConflicts(sections) {
  const errors = [];

  for (const key of SECTION_KEYS) {
    const items = sections[key];

    // Priorities inside a section must be exactly 1, 2, 3... (no gaps, no repeats)
    const priorities = items.map((i) => i.priority);
    if (priorities.some((p, i) => p !== i + 1)) {
      errors.push(`${key} priorities must be 1 to ${items.length} with no gaps or repeats (got ${priorities.join(', ')})`);
    }

    const seen = new Set();
    for (const item of items) {
      const value = JSON.stringify(itemValue(SECTIONS[key].kind, item));
      if (seen.has(value)) errors.push(`${key} lists "${describePreference(key, item)}" more than once`);
      seen.add(value);
    }
  }

  // Days are given one way: as preferred or as avoided, not both
  for (const [preferredKey, avoidedKey, what] of EITHER_OR) {
    if (sections[preferredKey].length && sections[avoidedKey].length) {
      errors.push(`Choose either preferred ${what} or avoided ${what}, not both`);
    }
  }

  // Times may be mixed, but one period cannot be both preferred and avoided
  const preferredPeriods = new Set(sections.preferredTimes.flatMap(periodsOf));
  const clash = [...new Set(sections.avoidedTimes.flatMap(periodsOf))].filter((p) => preferredPeriods.has(p));
  if (clash.length) {
    const [day, slot] = clash[0].split('|');
    const more = clash.length > 1 ? ` (and ${clash.length - 1} more)` : '';
    errors.push(`${day} period ${slot} is both preferred and avoided${more}`);
  }

  // An avoided day may also be a desired day off; a preferred one may not
  const days = (key) => new Set(sections[key].map((i) => i.day));
  const off = days('daysOff');
  for (const day of days('preferredDays')) {
    if (off.has(day)) errors.push(`${day} is both a preferred day and a desired day off`);
  }
  if (off.size === DAYS.length) errors.push('Every teaching day cannot be a desired day off');

  return errors;
}
