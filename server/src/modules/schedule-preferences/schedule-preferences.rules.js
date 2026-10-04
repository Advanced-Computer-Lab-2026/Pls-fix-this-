// Rules: pure business functions with no database access

// GUC teaching week; Friday is never a teaching day
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOTS = [1, 2, 3, 4, 5];

export const DAY_TYPES = ['preferDay', 'avoidDay', 'dayOff'];
export const SLOT_TYPES = ['preferSlots', 'avoidSlots'];
export const GROUP_TYPES = ['preferGroup'];
export const PREFERENCE_TYPES = [...DAY_TYPES, ...SLOT_TYPES, ...GROUP_TYPES];

export const MAX_PREFERENCES = 20;
export const MAX_NOTE_LENGTH = 500;

export const ADVISING_STUDENT_TYPE = 'advising';

// Shown with every response: preferences are wishes, not guarantees (req 57)
export const DISCLAIMER =
  'Preferences are not guaranteed and cannot override mandatory courses, prerequisites, published offerings, ' +
  'capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.';

export function isAdvisingStudent(user) {
  return user?.role === 'student' && user.studentType === ADVISING_STUDENT_TYPE;
}

// True while preferences may still be submitted (same comparison as Team 3's isBeforeDeadline)
export function isBeforeAdvisingDeadline(term, now = new Date()) {
  return term?.advisingDeadline != null && now.getTime() <= new Date(term.advisingDeadline).getTime();
}

// Keeps only the fields that belong to each item's type, in priority order
export function normalizePreferences(items) {
  return items.map((item) => {
    if (DAY_TYPES.includes(item.type)) return { type: item.type, day: item.day };
    if (SLOT_TYPES.includes(item.type)) {
      return { type: item.type, fromSlot: item.fromSlot, toSlot: item.toSlot, day: item.day ?? null };
    }
    return { type: item.type, group: item.group };
  });
}

// Checks a normalized, shape-valid list for duplicates and contradictions; returns error messages
export function findPreferenceConflicts(items) {
  const errors = [];
  const label = (i) => `preferences[${i}]`;

  const seen = new Map();
  items.forEach((item, i) => {
    const key = JSON.stringify(item);
    if (seen.has(key)) errors.push(`${label(i)} duplicates ${label(seen.get(key))}`);
    else seen.set(key, i);
  });

  const daysOf = (type) => new Set(items.filter((p) => p.type === type).map((p) => p.day));
  const preferred = daysOf('preferDay');
  const avoided = daysOf('avoidDay');
  const off = daysOf('dayOff');
  for (const day of preferred) {
    if (avoided.has(day)) errors.push(`${day} is both preferred and avoided`);
    if (off.has(day)) errors.push(`${day} is both preferred and a desired day off`);
  }
  if (off.size === DAYS.length) errors.push('Every teaching day cannot be a desired day off');

  // Same day (or both "every day") with overlapping slot ranges
  const overlaps = (a, b) => a.day === b.day && a.fromSlot <= b.toSlot && b.fromSlot <= a.toSlot;
  const preferSlots = items.filter((p) => p.type === 'preferSlots');
  const avoidSlots = items.filter((p) => p.type === 'avoidSlots');
  for (const p of preferSlots) {
    for (const a of avoidSlots) {
      if (overlaps(p, a)) {
        errors.push(`Slots ${p.fromSlot}-${p.toSlot} on ${p.day ?? 'every day'} are both preferred and avoided`);
      }
    }
  }

  return errors;
}
