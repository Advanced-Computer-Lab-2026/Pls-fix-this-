// Rules: pure business functions with no database access

// GUC teaching week; Friday is never a teaching day
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOTS = [1, 2, 3, 4, 5];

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

export const MAX_PREFERENCES = 20; // across all sections
export const MAX_NOTE_LENGTH = 500;

export const ROLES = { STUDENT: 'student', ADVISOR: 'advisor', COORDINATOR: 'coordinator' };
export const ADVISING_STUDENT_TYPE = 'advising';

// Shown with every response: preferences are wishes, not guarantees (req 57)
export const DISCLAIMER =
  'Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, ' +
  'capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.';

// Shown to Advisors / Coordinators when a student submitted nothing (req 58)
export const NO_PREFERENCES_MESSAGE = 'No preferences submitted for this term; a schedule can still be created.';

export function isAdvisingStudent(user) {
  return user?.role === ROLES.STUDENT && user.studentType === ADVISING_STUDENT_TYPE;
}

// Req 58: Coordinators see any advising student; Advisors only the students assigned to them.
// `student.advisorId` may be an id or a populated advisor document.
export function canViewStudentPreferences(user, student) {
  if (!user || !isAdvisingStudent(student)) return false;
  if (user.role === ROLES.COORDINATOR) return true;
  if (user.role === ROLES.ADVISOR) {
    const advisorId = student.advisorId?._id ?? student.advisorId;
    return advisorId != null && String(advisorId) === String(user.id);
  }
  return false;
}

// True while preferences may still be submitted (same comparison as Team 3's isBeforeDeadline)
export function isBeforeAdvisingDeadline(term, now = new Date()) {
  return term?.advisingDeadline != null && now.getTime() <= new Date(term.advisingDeadline).getTime();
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

export function countItems(sections) {
  return SECTION_KEYS.reduce((sum, key) => sum + (sections[key]?.length ?? 0), 0);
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

  const days = (key) => new Set(sections[key].map((i) => i.day));
  const preferred = days('preferredDays');
  const avoided = days('avoidedDays');
  const off = days('daysOff');
  for (const day of preferred) {
    if (avoided.has(day)) errors.push(`${day} is both a preferred and an avoided day`);
    if (off.has(day)) errors.push(`${day} is both a preferred day and a desired day off`);
  }
  if (off.size === DAYS.length) errors.push('Every teaching day cannot be a desired day off');

  // Same day (or both "every day") with overlapping slot ranges
  const overlaps = (a, b) => (a.day ?? null) === (b.day ?? null) && a.fromSlot <= b.toSlot && b.fromSlot <= a.toSlot;
  for (const p of sections.preferredTimes) {
    for (const a of sections.avoidedTimes) {
      if (overlaps(p, a)) {
        errors.push(`${describeSlots(p)} overlaps the avoided ${describeSlots(a)}`);
      }
    }
  }

  return errors;
}
