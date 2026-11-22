// Pure helpers for the Draft schedule tab (Team 4, reqs 62, 71-74, 80). Data in, answer out; no React,
// no API. The server checks every rule again; these only decide what the screen shows.

// Statuses in which the draft can still be changed (the same list as the server's)
export const EDITABLE_STATUSES = ['Draft', 'Reopened'];
export const isEditable = (schedule) => EDITABLE_STATUSES.includes(schedule?.status);

// Who may build the draft: a coordinator, or the student's own advisor (the student's assigned
// advisor is known by GUC email on the advising details page)
export function canBuildDraft(user, student) {
  if (user?.role === 'coordinator') return true;
  return user?.role === 'advisor'
    && Boolean(student?.assignedAdvisor?.gucEmail)
    && student.assignedAdvisor.gucEmail.toLowerCase() === String(user.email ?? '').toLowerCase();
}

// Terms the dropdown offers: every term that hasn't ended
export const isFutureTerm = (term) => term.phase !== 'ended';

// Req 71: the offering to add for a course. It must list the student's major; when several do,
// the one for the student's semester first, then the closest semester. null when none does.
export function pickOffering(offerings, major, semester) {
  const distance = (offering) => Math.min(
    ...offering.eligibleGroups.filter((g) => g.major === major).map((g) => Math.abs(g.semester - semester))
  );
  const forMajor = (offerings ?? []).filter((o) => (o.eligibleGroups ?? []).some((g) => g.major === major));
  return forMajor.sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

// Req 71: what a row of the Add-course picker shows.
//   { state: 'inDraft' } | { state: 'blocked', reason } | { state: 'add', offeringId }
export function pickerRow(course, { draftCodes, major, semester, hours }) {
  if (draftCodes.includes(course.courseCode)) return { state: 'inDraft' };
  const offering = pickOffering(course.offerings, major, semester);
  if (!offering) return { state: 'blocked', reason: `No offering for ${major} this term` };
  if (hours?.limit != null && course.creditHours > hours.remaining) {
    return { state: 'blocked', reason: `${course.creditHours} h, only ${Math.max(hours.remaining, 0)} remaining` };
  }
  return { state: 'add', offeringId: offering.offeringId };
}

// Req 71: search on code or name, ignoring case and spaces ("csen401" finds "CSEN 401")
export function matchesSearch(course, text) {
  const squash = (value) => String(value ?? '').toLowerCase().replace(/\s+/g, '');
  const wanted = squash(text);
  return !wanted || squash(course.courseCode).includes(wanted) || squash(course.courseName).includes(wanted);
}

// Req 71: the badge on a course row
export function courseBadge(course) {
  if (course.mandatory) return { label: 'Mandatory', tone: 'warning' };
  if (course.courseType === 'elective') return { label: 'Elective', tone: 'info' };
  if (course.courseType === 'huma') return { label: 'Humanities', tone: 'neutral' };
  return null;
}

// Req 71: the slots assigned to a course, as "Lecture 1 · Tutorial 3", or "No slots yet"
export function slotSummary(slots) {
  if (!slots?.length) return 'No slots yet';
  const order = { Lecture: 0, Tutorial: 1, Lab: 2 };
  const parts = [...new Set(slots.map((s) => `${s.type} ${s.groupNumber}`))];
  return parts.sort((a, b) => (order[a.split(' ')[0]] ?? 9) - (order[b.split(' ')[0]] ?? 9) || a.localeCompare(b)).join(' · ');
}

// Req 73: how full the hours bar is (0-100) and its tone
export function hoursBar(hours) {
  if (!hours || hours.limit == null || hours.limit <= 0) return { percent: 0, tone: 'neutral' };
  const percent = Math.min(100, Math.round((hours.selected / hours.limit) * 100));
  return { percent, tone: hours.overLimit ? 'danger' : 'accent' };
}

// Req 74: "What's left to do", worked out from the loaded draft without running the validation.
//   courses: the draft's courses (each with its slots); mandatoryCodes: Team 5's mandatory list
export function leftToDo(courses, hours, mandatoryCodes) {
  const inDraft = new Set(courses.map((c) => c.courseCode));
  return {
    withoutSlots: courses.filter((c) => !c.slots?.length).length,
    missingMandatory: mandatoryCodes.filter((code) => !inDraft.has(code)).length,
    overBy: hours?.overLimit ? -hours.remaining : 0,
  };
}

// "14:32", or "3 Nov, 14:32" when not today
export function savedAt(date, now = new Date()) {
  if (!date) return '';
  const d = new Date(date);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString()
    ? time
    : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

// Reqs 75-78: a course's assigned slots as groups (Lecture 1, Tutorial 3...), each with its meetings and
// slot ids, lecture first. A group can meet more than once a week.
export function slotGroups(slots) {
  const order = { Lecture: 0, Tutorial: 1, Lab: 2 };
  const byKey = new Map();
  for (const slot of slots ?? []) {
    const key = `${slot.type} ${slot.groupNumber}`;
    if (!byKey.has(key)) byKey.set(key, { key, type: slot.type, groupNumber: slot.groupNumber, slotIds: [], meetings: [] });
    const group = byKey.get(key);
    group.slotIds.push(String(slot.slotId));
    group.meetings.push({ day: slot.day, startTime: slot.startTime, endTime: slot.endTime, room: slot.room });
  }
  return [...byKey.values()].sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || a.groupNumber - b.groupNumber);
}
