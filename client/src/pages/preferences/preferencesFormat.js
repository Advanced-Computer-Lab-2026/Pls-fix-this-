// Scheduling preferences (reqs 57, 58). Pure: API values in, form state or text out.

// GUC teaching week (no Friday) and the five numbered slots with their start times
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const SLOTS = [
  { number: 1, time: '08:15' },
  { number: 2, time: '10:00' },
  { number: 3, time: '11:45' },
  { number: 4, time: '13:45' },
  { number: 5, time: '15:45' },
];
export const MAX_NOTE_LENGTH = 500;

// kind: what one item holds. Each section is ranked on its own (priority 1, 2, 3...)
export const SECTIONS = [
  { key: 'preferredDays', title: 'Preferred days', kind: 'day' },
  { key: 'avoidedDays', title: 'Avoided days', kind: 'day' },
  { key: 'daysOff', title: 'Desired days off', kind: 'day' },
  { key: 'preferredTimes', title: 'Preferred times', kind: 'slots' },
  { key: 'avoidedTimes', title: 'Avoided times', kind: 'slots' },
  { key: 'preferredGroups', title: 'Preferred groups', kind: 'group' },
];

// Days and times are each given one way, preferred or avoided (the server refuses both).
// The editor shows one box per pair with a switch between its two sections.
export const PAIRS = [
  { key: 'days', title: 'Days', options: ['preferredDays', 'avoidedDays'] },
  { key: 'times', title: 'Times', options: ['preferredTimes', 'avoidedTimes'] },
];
const pairOf = (sectionKey) => PAIRS.find((pair) => pair.options.includes(sectionKey));

// The boxes of the editor in screen order: a pair, or a section on its own
export const LAYOUT = [
  { pair: PAIRS[0] },
  { section: SECTIONS.find((s) => s.key === 'daysOff') },
  { pair: PAIRS[1] },
  { section: SECTIONS.find((s) => s.key === 'preferredGroups') },
];

// Switches a pair to another of its sections; the items already listed keep their order
export function choose(draft, pairKey, sectionKey) {
  const current = draft.chosen[pairKey];
  if (current === sectionKey) return draft;
  return {
    ...draft,
    chosen: { ...draft.chosen, [pairKey]: sectionKey },
    [sectionKey]: draft[current],
    [current]: [],
  };
}

// Short enough for two slot pickers to sit on one line: "4 · 13:45"
export const slotLabel = (number) => {
  const slot = SLOTS.find((s) => s.number === Number(number));
  return slot ? `${slot.number} · ${slot.time}` : String(number);
};

// A new, empty item of a section
export function blankItem(kind) {
  if (kind === 'day') return { day: DAYS[0] };
  if (kind === 'slots') return { day: '', fromSlot: 1, toSlot: 1 };
  return { group: '' };
}

// Saved preferences → the editable lists (already in priority order). null → every section empty.
// Each pair opens on its avoided section only when that is the one saved.
export function toDraft(preferences) {
  const draft = { note: preferences?.note ?? '', chosen: {} };
  for (const { key, kind } of SECTIONS) {
    draft[key] = (preferences?.[key] ?? []).map((item) => {
      if (kind === 'day') return { day: item.day };
      if (kind === 'slots') return { day: item.day ?? '', fromSlot: item.fromSlot, toSlot: item.toSlot };
      return { group: String(item.group) };
    });
  }
  for (const { key, options } of PAIRS) {
    const [preferred, avoided] = options;
    draft.chosen[key] = draft[avoided].length && !draft[preferred].length ? avoided : preferred;
  }
  return draft;
}

// The editable lists → the PUT body. Priority is the place on screen (1 = top).
// "Every day" is sent without a day; a group is sent as typed so the server can reject a bad one.
// The section a pair is not switched to is sent empty.
export function toBody(draft) {
  const body = { note: draft.note };
  for (const { key, kind } of SECTIONS) {
    const pair = pairOf(key);
    const items = pair && draft.chosen[pair.key] !== key ? [] : draft[key];
    body[key] = items.map((item, index) => {
      const priority = index + 1;
      if (kind === 'day') return { priority, day: item.day };
      if (kind === 'slots') {
        const range = { priority, fromSlot: Number(item.fromSlot), toSlot: Number(item.toSlot) };
        return item.day ? { ...range, day: item.day } : range;
      }
      return { priority, group: item.group === '' ? null : Number(item.group) };
    });
  }
  return body;
}

// The server names fields as the API does; the student reads them as the form labels them
const FIELD_WORDS = [
  [/^fromSlot\b/, 'The start slot'],
  [/^toSlot\b/, 'The end slot'],
  [/\btoSlot\b/, 'the end slot'],
  [/^day\b/, 'The day'],
  [/^group\b/, 'The group'],
  [/^priority\b/, 'The priority'],
];
const readable = (text) => FIELD_WORDS.reduce((out, [pattern, words]) => out.replace(pattern, words), text);

// The server joins every problem with "; ". Problems that name an item ("avoidedTimes[0].fromSlot
// must not be after toSlot") go next to that item; the rest are shown above the form.
//   → { items: { 'avoidedTimes.0': ['fromSlot must not be after toSlot'] }, general: [...] }
export function parseErrors(message = '') {
  const items = {};
  const general = [];
  for (const part of message.split('; ').filter(Boolean)) {
    const match = /^(\w+)\[(\d+)\]\.?(.*)$/.exec(part);
    if (match && SECTIONS.some((s) => s.key === match[1])) {
      const id = `${match[1]}.${match[2]}`;
      (items[id] ??= []).push(readable(match[3]) || part);
    } else {
      general.push(part);
    }
  }
  return { items, general };
}

// How long until the advising deadline, for the pill in the page header: "3 days left",
// "1 day left", "Closes today", or null once it has passed (or when there is no deadline)
export function deadlineText(deadline, now = new Date()) {
  const end = new Date(deadline);
  if (!deadline || Number.isNaN(end.getTime()) || end < now) return null;
  const startOf = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((startOf(end) - startOf(now)) / (24 * 3600 * 1000));
  if (days === 0) return 'Closes today';
  return `${days} ${days === 1 ? 'day' : 'days'} left`;
}

// What the student has listed so far, one line per box of the editor, for the summary panel:
//   → [{ key: 'days', title: 'Preferred days', count: 2 }, ...]
export function summaryOf(draft) {
  return LAYOUT.map(({ pair, section: single }) => {
    const section = pair ? SECTIONS.find((s) => s.key === draft.chosen[pair.key]) : single;
    return { key: pair?.key ?? section.key, title: section.title, count: draft[section.key].length };
  });
}

// Moves the item at index one place up (-1) or down (+1)
export function move(list, index, step) {
  const target = index + step;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
