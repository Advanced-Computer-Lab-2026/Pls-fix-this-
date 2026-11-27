// What the offering screens know about an offering: allowed values, how it is shown, and how the
// form's rows become the body the API takes. Pure data and helpers, no React.
import { DAYS, PERIODS } from '../../components/schedule/WeeklySchedule.jsx';

export { DAYS, PERIODS };
export const MAJORS = ['CSEN', 'DMET'];
export const SEMESTERS = Array.from({ length: 10 }, (_, index) => index + 1);
export const SLOT_TYPES = ['Lecture', 'Tutorial', 'Lab'];

// When the server sends the admin to Offerings → Manage groups (a core course can't add or remove a
// group on its own), the link to that page for the offering's semester; null for any other error.
//   slot: the meeting being added or deleted ({ type, major }), for the major and a new lecture group
export function manageGroupsLink(error, offering, slot) {
  const message = typeof error === 'string' ? error : error?.message ?? '';
  if (!message.includes('Manage groups') || !offering?.eligibleGroups?.length) return null;
  const majors = [...new Set(offering.eligibleGroups.map((g) => g.major))];
  const major = majors.includes(slot?.major) ? slot.major : majors[0];
  const termId = offering.term?._id ?? offering.term;
  const newLecture = message.includes('A new lecture group');
  return `/admin/offerings/add-group?termId=${termId}&major=${major}&semester=${offering.eligibleGroups[0].semester}${newLecture ? '&join=new' : ''}`;
}

export const STATUSES = {
  draft: { label: 'Draft', tone: 'neutral' },
  published: { label: 'Published', tone: 'success' },
};

export const termName = (term) => term?.name ?? (term ? `${term.season} ${term.academicYear}` : '—');

// "CSEN semester 5, DMET semester 5"
export const groupsText = (eligibleGroups = []) =>
  eligibleGroups.map(({ major, semester }) => `${major} semester ${semester}`).join(', ') || '—';

// "2 lecture, 14 tutorial, 14 lab groups" from { Lecture: 2, Tutorial: 14, Lab: 14 }
export const groupCountsText = (counts = {}) =>
  SLOT_TYPES.filter((type) => counts[type])
    .map((type) => `${counts[type]} ${type.toLowerCase()}`)
    .join(', ') || '—';

export const periodOf = (slot) => PERIODS.find((period) => period.startTime === slot.startTime && period.endTime === slot.endTime);
export const timeText = (slot) => `${slot.startTime}–${slot.endTime}`;
export const dayLabel = (key) => DAYS.find((day) => day.key === key)?.label ?? key;

// "Tutorial 2", as a slot is named in buttons and dialogs
export const slotName = (slot) => `${slot.type} ${slot.groupNumber}`;

// One entry of changes-needed as a sentence: "Lecture 1 meets once a week and needs 1 more meeting"
export function changeText({ type, groupNumber, meetings, expected, change, count }) {
  const times = (n) => (n === 1 ? 'once' : `${n} times`);
  const need = change === 'add' ? `needs ${count} more meeting${count === 1 ? '' : 's'}` : `has ${count} meeting${count === 1 ? '' : 's'} too many`;
  return `${type} ${groupNumber} meets ${meetings === 0 ? 'never' : times(meetings)} a week instead of ${times(expected)}: it ${need}.`;
}

// Week order, then start time, then group: how slots are listed
const dayIndex = (slot) => DAYS.findIndex((day) => day.key === slot.day);
export const bySchedule = (a, b) =>
  a.groupNumber - b.groupNumber || dayIndex(a) - dayIndex(b) || a.startTime.localeCompare(b.startTime);

// 2 hours = 1 weekly meeting (odd hours round up): what each group of a course usually needs
export function meetingsText(course) {
  if (!course) return '';
  const parts = [
    ['lectureHours', 'lecture'],
    ['tutorialHours', 'tutorial'],
    ['labHours', 'lab'],
  ]
    .filter(([key]) => course[key] > 0)
    .map(([key, label]) => {
      const meetings = Math.ceil(course[key] / 2);
      return `${meetings} ${label}${meetings === 1 ? '' : 's'}`;
    });
  return parts.length ? `Each group usually meets for ${parts.join(', ')} a week.` : '';
}

// ---------- the form ----------

let nextKey = 0;
export const newSlotRow = (overrides = {}) => ({
  key: `slot-${(nextKey += 1)}`,
  type: 'Lecture',
  groupNumber: '1',
  lectureGroup: '1',
  // no day or period until one is chosen (a default looked like a real choice)
  day: '',
  period: '',
  room: '',
  instructorId: '',
  maxCapacity: '25',
  major: '', // tutorials and labs of an offering for several majors: the major the section is for
  ...overrides,
});
export const newGroupRow = (overrides = {}) => ({ key: `group-${(nextKey += 1)}`, major: 'CSEN', semester: '1', ...overrides });

// An offering open to CSEN and DMET shares its lectures, but each tutorial and lab section is for
// one of the majors. majors: the offering's majors, in the order of its eligible groups.
export const majorsOf = (groups) => [...new Set(groups.map((group) => group.major))];
// The major a row's section is for: its own choice while that is one of the offering's majors,
// otherwise the first of them (so a new row is never left without one)
export const majorOf = (row, majors) => (row.type === 'Lecture' ? '' : majors.includes(row.major) ? row.major : majors[0] ?? '');

// "Lecture group 1 has 10 tutorial groups": makes the rows say exactly that, and leaves every other
// lecture group and every row already there as it is.
//   - the lecture group gets its lecture rows if it has none yet (one per weekly lecture);
//   - it has fewer groups than asked: the missing ones are added, numbered after the highest group
//     number of the whole offering, one row per weekly tutorial and lab (2 hours = 1 meeting);
//   - it has more: its highest-numbered groups are removed.
// Only the single empty row a new form starts with is dropped.
// major (with the offering's majors): count and add only that major's groups under the lecture
// group, e.g. "lecture group 1 has 3 DMET tutorial groups"; left out, every group counts.
export function generateSlotRows(rows, course, lectureGroup, count, major = '', majors = []) {
  const meetings = (key, fallback) => (course ? Math.ceil((course[key] ?? 0) / 2) : fallback);
  const repeat = (n, make) => Array.from({ length: n }, make);
  let next = rows.length === 1 && rows[0].room.trim() === '' ? [] : [...rows];

  if (!next.some((row) => row.type === 'Lecture' && Number(row.groupNumber) === lectureGroup)) {
    next.push(...repeat(meetings('lectureHours', 1), () => newSlotRow({ type: 'Lecture', groupNumber: String(lectureGroup), maxCapacity: '200' })));
  }

  const under = (row) => row.type !== 'Lecture' && Number(row.lectureGroup) === lectureGroup && (!major || majorOf(row, majors) === major);
  const mine = [...new Set(next.filter(under).map((row) => Number(row.groupNumber)))].sort((a, b) => a - b);
  if (mine.length > count) {
    const surplus = mine.slice(count);
    next = next.filter((row) => !(under(row) && surplus.includes(Number(row.groupNumber))));
  } else {
    const first = Math.max(0, ...next.filter((row) => row.type !== 'Lecture').map((row) => Number(row.groupNumber) || 0)) + 1;
    for (let group = first; group < first + count - mine.length; group += 1) {
      for (const [type, key, fallback] of [['Tutorial', 'tutorialHours', 1], ['Lab', 'labHours', 0]]) {
        next.push(...repeat(meetings(key, fallback), () => newSlotRow({ type, groupNumber: String(group), lectureGroup: String(lectureGroup), major })));
      }
    }
  }

  // Lectures first, then the groups of each lecture group in order (rows that tie keep their order)
  const rank = (row) =>
    row.type === 'Lecture'
      ? [0, Number(row.groupNumber) || 0, 0, 0]
      : [1, Number(row.lectureGroup) || 0, Number(row.groupNumber) || 0, row.type === 'Tutorial' ? 0 : 1];
  return next
    .map((row, index) => ({ row, index, rank: rank(row) }))
    .sort((a, b) => a.rank.reduce((diff, value, i) => diff || value - b.rank[i], 0) || a.index - b.index)
    .map((entry) => entry.row);
}

// An offering for several majors numbers its tutorial and lab groups one major after the other, in the
// offering's major order: CSEN 1, 2, then DMET 3, 4. Adding a CSEN group later makes it CSEN 3 and moves
// the DMET groups up to 4, 5 (instead of CSEN 5 after DMET). Used on the new-offering form only, where
// nothing is saved yet; a saved offering's numbers never change, since students and templates use them.
// A group keeps its lecture group, and its tutorial and lab (same number, same major) stay one group.
export function renumberSections(rows, majors) {
  if (majors.length < 2) return rows;
  const sectionKey = (row) => `${majorOf(row, majors)}|${Number(row.groupNumber)}`;
  const order = new Map();
  for (const row of rows) {
    if (row.type === 'Lecture' || order.has(sectionKey(row))) continue;
    order.set(sectionKey(row), [majors.indexOf(majorOf(row, majors)), Number(row.lectureGroup) || 0, Number(row.groupNumber) || 0]);
  }
  const newNumber = new Map(
    [...order]
      .sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
      .map(([key], index) => [key, String(index + 1)])
  );
  const renumbered = rows.map((row) => (row.type === 'Lecture' ? row : { ...row, groupNumber: newNumber.get(sectionKey(row)) }));
  // lectures first, then the groups in their new order (rows that tie keep their order)
  const rank = (row) => (row.type === 'Lecture' ? [0, Number(row.groupNumber) || 0] : [1, Number(row.groupNumber)]);
  return renumbered
    .map((row, index) => ({ row, index, rank: rank(row) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.index - b.index)
    .map((entry) => entry.row);
}

// How many tutorial/lab groups a lecture group has in the rows so far
export const groupsUnder = (rows, lectureGroup, major = '', majors = []) =>
  new Set(
    rows
      .filter((row) => row.type !== 'Lecture' && Number(row.lectureGroup) === Number(lectureGroup) && (!major || majorOf(row, majors) === major))
      .map((row) => Number(row.groupNumber))
  ).size;

// Rows for a new offering with the same lecture groups and tutorial/lab groups as an offering the
// study group already has (referenceSlots): the same group numbers under the same lecture groups,
// with as many weekly meetings as this course's hours call for. Times and rooms are left to fill in.
export function rowsLike(referenceSlots, course) {
  const meetings = (key) => Math.ceil((course?.[key] ?? 0) / 2);
  const repeat = (n, make) => Array.from({ length: n }, make);
  const lectureGroups = [...new Set(referenceSlots.filter((slot) => slot.type === 'Lecture').map((slot) => slot.groupNumber))].sort((a, b) => a - b);
  const groups = new Map();
  const majorOfGroup = new Map();
  for (const slot of referenceSlots) {
    if (slot.type === 'Lecture') continue;
    if (!groups.has(slot.groupNumber)) groups.set(slot.groupNumber, slot.lectureGroup);
    if (slot.major) majorOfGroup.set(slot.groupNumber, slot.major);
  }

  const rows = lectureGroups.flatMap((number) => repeat(meetings('lectureHours'), () => newSlotRow({ type: 'Lecture', groupNumber: String(number), maxCapacity: '200' })));
  for (const [number, lectureGroup] of [...groups].sort((a, b) => a[0] - b[0])) {
    for (const [type, key] of [['Tutorial', 'tutorialHours'], ['Lab', 'labHours']]) {
      rows.push(...repeat(meetings(key), () => newSlotRow({ type, groupNumber: String(number), lectureGroup: String(lectureGroup), major: majorOfGroup.get(number) ?? '' })));
    }
  }
  return { rows, lectureGroups: lectureGroups.length, groups: groups.size };
}

// One entry of missing-groups as text: "Tutorial 3 and Lab 3"
export const missingText = (missing) => {
  const names = missing.map((group) => `${group.type} ${group.groupNumber}`);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
};

// The eligible groups a course suggests: its recommended majors that share one semester
// (an offering serves one semester)
export function suggestedGroups(course) {
  const withSemester = (course?.recommendedFor ?? []).filter((entry) => entry.semester);
  const semester = withSemester[0]?.semester;
  return withSemester.filter((entry) => entry.semester === semester).map((entry) => newGroupRow({ major: entry.major, semester: String(semester) }));
}

// One row of the slots editor as the API's slot
// majors: the offering's majors. The major of a section is only sent when there is a choice;
// with one major the server fills it in.
export function slotBody(row, majors = []) {
  const period = PERIODS.find((entry) => String(entry.number) === String(row.period));
  return {
    type: row.type,
    groupNumber: Number(row.groupNumber),
    // tutorials and labs name the lecture group they belong to; lectures must not
    ...(row.type === 'Lecture' ? {} : { lectureGroup: Number(row.lectureGroup) }),
    day: row.day,
    // no period chosen yet: left out (the form doesn't save such a row)
    startTime: period?.startTime,
    endTime: period?.endTime,
    room: row.room.trim(),
    ...(row.instructorId ? { instructorId: row.instructorId } : {}),
    maxCapacity: Number(row.maxCapacity),
    ...(row.type !== 'Lecture' && majors.length > 1 ? { major: majorOf(row, majors) } : {}),
  };
}

export function offeringBody({ courseCode, termId, instructorIds, groups, slots }) {
  return {
    courseCode,
    termId,
    instructorIds,
    eligibleGroups: groups.map(({ major, semester }) => ({ major, semester: Number(semester) })),
    slots: slots.map((row) => slotBody(row, majorsOf(groups))),
  };
}

// A group that meets more than once a week has one row per meeting (Lab 1 with 4 lab hours: two rows).
// For each row, by key: which meeting of its group it is ({ number, of }) and whether it starts its
// group in the list (a different group than the row before).
export function meetingInfo(rows) {
  const groupOf = (row) => `${row.type}-${row.groupNumber}`;
  const totals = new Map();
  for (const row of rows) totals.set(groupOf(row), (totals.get(groupOf(row)) ?? 0) + 1);
  const seen = new Map();
  const info = new Map();
  rows.forEach((row, index) => {
    const number = (seen.get(groupOf(row)) ?? 0) + 1;
    seen.set(groupOf(row), number);
    info.set(row.key, { number, of: totals.get(groupOf(row)), startsGroup: index > 0 && groupOf(rows[index - 1]) !== groupOf(row) });
  });
  return info;
}

// [1, 2, 3, 5, 7, 8] -> "1–3, 5, 7–8"
export function rangesText(numbers) {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j;
  }
  return parts.join(', ');
}

// Which tutorial/lab groups each lecture group has: [{ lecture: 1, groups: [1, 2, 3] }, …], by lecture.
// Works on saved slots and on form rows. majors (optional): only those majors' groups (a group with no
// major is kept).
export function lectureSplitOf(slots, majors) {
  const byLecture = new Map();
  for (const slot of slots) {
    if (slot.type === 'Lecture') continue;
    if (majors && slot.major && !majors.includes(slot.major)) continue;
    const lecture = Number(slot.lectureGroup);
    const group = Number(slot.groupNumber);
    if (!(lecture >= 1) || !(group >= 1)) continue;
    if (!byLecture.has(lecture)) byLecture.set(lecture, new Set());
    byLecture.get(lecture).add(group);
  }
  return [...byLecture]
    .sort((a, b) => a[0] - b[0])
    .map(([lecture, groups]) => ({ lecture, groups: [...groups].sort((a, b) => a - b) }));
}

// ---------- one course for several semesters at once ----------
// At GUC a course like DMET 502 is given to DMET semester 5 and CSEN semester 7 together, but each
// semester numbers its own groups (5DMET1, 7MET1). It is saved as one offering per semester.

// Every recommended group of a course, in all its semesters (the form then splits by semester)
export function suggestedAllGroups(course) {
  return (course?.recommendedFor ?? [])
    .filter((entry) => entry.semester)
    .map((entry) => newGroupRow({ major: entry.major, semester: String(entry.semester) }));
}

// The semesters of the eligible groups, in order, as strings ('5', '7')
export const semestersOf = (groups) =>
  [...new Set(groups.map((group) => String(group.semester)))].sort((a, b) => Number(a) - Number(b));

// "DMET semester 5", "CSEN + DMET semester 7"
export const semesterGroupsText = (groups, semester) =>
  `${majorsOf(groups.filter((group) => String(group.semester) === String(semester))).join(' + ')} semester ${semester}`;

// The multi-semester body: one part per semester, with that semester's groups and slot rows.
// semesterOfRow: which semester a row belongs to.
export function multiSemesterBody({ courseCode, termId, instructorIds, groups, slots, semesterOfRow }) {
  return {
    courseCode,
    termId,
    instructorIds,
    parts: semestersOf(groups).map((semester) => {
      const mine = groups.filter((group) => String(group.semester) === semester);
      return {
        eligibleGroups: mine.map(({ major }) => ({ major, semester: Number(semester) })),
        slots: slots.filter((row) => semesterOfRow(row) === semester).map((row) => slotBody(row, majorsOf(mine))),
      };
    }),
  };
}

// The rows being edited as slots the weekly grid can show
export function previewSlots(rows, course) {
  return rows
    // only rows with a day and a period can sit on the grid
    .filter((row) => row.day && row.period && (row.room.trim() !== '' || rows.length === 1))
    .map((row) => {
      const slot = slotBody(row);
      return { ...slot, slotId: row.key, courseCode: course?.code ?? 'Course', courseName: course?.name ?? '' };
    });
}

// ---------- a semester's groups, per major (every core course of a major has the same ones) ----------

// The major whose lecture groups are the course's lectures when several majors share it: CSEN when
// it's one of them (the other major's lecture groups each attend one of CSEN's lectures)
export const hostMajor = (majors) => (majors.includes('CSEN') ? 'CSEN' : majors[0] ?? '');

// One major's tutorial groups in the rows, grouped by the lecture they attend (as the server compares
// them): [[1, 2], [3, 4]]
export function majorPartitionOf(rows, major, majors) {
  const byLecture = new Map();
  for (const row of rows) {
    if (row.type === 'Lecture' || majorOf(row, majors) !== major) continue;
    const lecture = Number(row.lectureGroup) || 0;
    if (!byLecture.has(lecture)) byLecture.set(lecture, new Set());
    byLecture.get(lecture).add(Number(row.groupNumber));
  }
  return [...byLecture.values()].map((set) => [...set].sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
}

// The rows a new offering starts with, from each major's groups (GET /group-structure):
// the host major's lecture groups become the lectures, each with its tutorial groups; another major's
// lecture group attends the lecture chosen in shares ({ DMET: { 0: 2 } }: DMET's 1st lecture group
// attends Lecture 2), by default its own number (or the last lecture). Each group gets as many
// tutorials and labs a week as the course's hours call for (2 hours = one meeting).
export function rowsForStructure(structure, course, shares = {}) {
  const meetings = (key) => Math.ceil((course?.[key] ?? 0) / 2);
  const repeat = (n, make) => Array.from({ length: n }, make);
  const list = structure?.majors ?? [];
  if (!list.some((m) => m.partition.length)) return [];
  const host = hostMajor(list.map((m) => m.major));
  const hostPartition = list.find((m) => m.major === host)?.partition ?? [];
  const lectures = Math.max(hostPartition.length, 1);
  const rows = [];
  for (let n = 1; n <= lectures; n += 1) {
    rows.push(...repeat(Math.max(meetings('lectureHours'), 1), () => newSlotRow({ type: 'Lecture', groupNumber: String(n), maxCapacity: '200' })));
  }
  for (const { major, partition } of list) {
    partition.forEach((groups, i) => {
      const lecture = major === host ? i + 1 : Number(shares[major]?.[i]) || Math.min(i + 1, lectures);
      for (const g of groups) {
        for (const [type, key] of [['Tutorial', 'tutorialHours'], ['Lab', 'labHours']]) {
          rows.push(...repeat(meetings(key), () => newSlotRow({ type, groupNumber: String(g), lectureGroup: String(lecture), major })));
        }
      }
    });
  }
  return rows;
}
