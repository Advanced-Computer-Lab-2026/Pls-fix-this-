// Rules: an advisor's sick leave and the temporary cover of their students (Sprint 3). Pure: plain
// input in, answer out; no database, no HTTP.
//
// The workflow: an advisor (or the Coordinator for them) files a sick leave with an expected return
// date; there is no approval step. The Coordinator splits the advisor's students into one or more
// groups and offers each group to one or more available advisors; the first to accept covers that
// group until the leave ends (on the return date, or earlier when the Coordinator ends it).

export const OFFER_STATUSES = ['pending', 'accepted', 'declined', 'closed'];
export const LEAVE_STATUSES = ['awaiting_cover', 'covered', 'ended'];
export const END_REASONS = ['returned_on_date', 'ended_early'];
export const REASON_MAX_LENGTH = 300;
// A sick leave is planned for at most this long; it can be extended later
export const MAX_LEAVE_DAYS = 180;

const DAY = 24 * 60 * 60 * 1000;
const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);

// The expected return date must be a later day than today, and not too far ahead. → [] or problems
export function checkReturnDate(expectedReturn, now = new Date()) {
  const date = new Date(expectedReturn);
  if (Number.isNaN(date.getTime())) return ['The expected return date is not a valid date'];
  const startOfTomorrow = new Date(now);
  startOfTomorrow.setHours(24, 0, 0, 0);
  if (date < startOfTomorrow) return ['The expected return date must be after today'];
  if (date.getTime() - now.getTime() > MAX_LEAVE_DAYS * DAY) {
    return [`A sick leave is planned for at most ${MAX_LEAVE_DAYS} days; extend it later if needed`];
  }
  return [];
}

// The leave's state, worked out from what happened (never stored):
//   ended: it was ended (on its date or early); covered: every group has a cover; else awaiting_cover
export function leaveStatusOf(leave) {
  if (leave.endedAt) return 'ended';
  const groups = leave.groups ?? [];
  return groups.length > 0 && groups.every((group) => group.coverAdvisor) ? 'covered' : 'awaiting_cover';
}

// Is this leave due to end now (its return date has come and it has not ended yet)?
export const isDueToEnd = (leave, now = new Date()) => !leave.endedAt && new Date(leave.expectedReturn) <= now;

// The groups the Coordinator sets for the students not covered yet. Every one of those students must
// be in exactly one group, each group needs at least one candidate, and a candidate must be available
// (in the advising system, active, not on leave), not the advisor on leave, and offered one group only:
// not two of these groups, nor one when they already cover another group of this leave. → [] or problems
//   groups: [{ students: [id], candidates: [id] }]; openStudents: the advisor's students not yet covered
//   available: ids of the advisors who may cover; advisorId: the advisor on leave
//   covering: ids of the advisors already covering a group of this leave
export function checkGroups({ groups, openStudents, available, advisorId, covering = [] }) {
  const problems = [];
  if (!groups.length) problems.push('Add at least one group');
  const open = new Set(openStudents.map(String));
  const seen = new Map();
  const offeredIn = new Map(); // advisor id -> the group they are offered
  groups.forEach((group, i) => {
    const label = `Group ${i + 1}`;
    if (!group.students.length) problems.push(`${label} has no students`);
    if (!group.candidates.length) problems.push(`${label} needs at least one advisor to offer it to`);
    for (const id of group.students.map(String)) {
      if (!open.has(id)) problems.push(`${label}: a student is not one of this advisor's students waiting for cover`);
      else if (seen.has(id)) problems.push(`${label}: a student is already in ${seen.get(id)}`);
      else seen.set(id, label);
    }
    for (const id of new Set(group.candidates.map(String))) {
      if (sameId(id, advisorId)) problems.push(`${label}: the advisor on leave cannot cover their own students`);
      else if (!available.map(String).includes(id)) problems.push(`${label}: an advisor offered the cover is not available (on leave, inactive or not in the advising system)`);
      else if (covering.map(String).includes(id)) problems.push(`${label}: an advisor offered the cover already covers another group of this leave`);
      else if (offeredIn.has(id)) problems.push(`${label}: an advisor is already offered ${offeredIn.get(id)}; offer each advisor one group only`);
      else offeredIn.set(id, label);
    }
  });
  const missing = [...open].filter((id) => !seen.has(id)).length;
  if (missing) problems.push(`${missing} student${missing === 1 ? ' is' : 's are'} in no group: every student needs a cover`);
  return [...new Set(problems)];
}

// A fair split the Coordinator can start from: groups of about three students, with two advisors asked
// for each group when there are enough. The students who need the most care (on probation, requests
// waiting) are shared out over the groups, and the advisors with the fewest students are asked first.
//   students: [{ id, academicStanding, waitingRequests }]; advisors: [{ id, assignedStudentCount }]
// → [{ students: [id], candidates: [id] }], the shape setGroups takes; [] when it cannot be split
export const SUGGESTED_GROUP_SIZE = 3;
export function suggestGroups(students, advisors) {
  if (!students.length || !advisors.length) return [];
  const bySize = Math.ceil(students.length / SUGGESTED_GROUP_SIZE);
  const count = Math.min(bySize, Math.max(1, Math.floor(advisors.length / 2)));
  const groups = Array.from({ length: count }, () => ({ students: [], candidates: [] }));
  const care = (s) => (s.academicStanding === 'probation' ? 2 : 0) + (s.waitingRequests ?? []).length;
  [...students].sort((a, b) => care(b) - care(a)).forEach((s, i) => groups[i % count].students.push(s.id));
  [...advisors]
    .sort((a, b) => a.assignedStudentCount - b.assignedStudentCount)
    .forEach((a, i) => groups[i % count].candidates.push(a.id));
  return groups;
}

// An advisor answers an offer of one group. → { error } or the group's new state:
//   { offers, coverAdvisor, allDeclined }. Accepting wins only while nobody has accepted yet; the
//   other pending offers then close. When every offer is declined the Coordinator must pick again.
export function respondToOffer(group, advisorId, accept, now = new Date()) {
  const mine = (group.offers ?? []).find((offer) => sameId(offer.advisor, advisorId));
  if (!mine) return { error: { status: 403, message: 'This cover was not offered to you' } };
  if (group.coverAdvisor) {
    return { error: { status: 409, message: sameId(group.coverAdvisor, advisorId) ? 'You already cover these students' : 'Another advisor has already taken this cover' } };
  }
  if (mine.status !== 'pending') return { error: { status: 409, message: `You already ${mine.status} this offer` } };

  const offers = group.offers.map((offer) => {
    if (sameId(offer.advisor, advisorId)) return { ...offer, status: accept ? 'accepted' : 'declined', respondedAt: now };
    return accept && offer.status === 'pending' ? { ...offer, status: 'closed', respondedAt: now } : offer;
  });
  return {
    offers,
    coverAdvisor: accept ? advisorId : null,
    allDeclined: !accept && offers.every((offer) => offer.status === 'declined'),
  };
}

// Read-only access while on leave: is the viewer the advisor this student is covered for right now?
// Other modules' VIEW checks (never their actions) also allow this advisor, so an advisor on sick leave
// keeps seeing their students while the cover acts for them.
//   student: a user document with its advisorHistory (an open temporary entry names coverFor)
export function isOnLeaveAdvisorOf(viewer, student) {
  if (viewer?.role !== 'advisor') return false;
  return (student?.advisorHistory ?? []).some((entry) => !entry.to && entry.temporary && sameId(entry.coverFor, viewer.id));
}

// --- The handover report and the messages ----------------------------------------------------------

const REQUEST_LABELS = {
  slot_change: 'slot-change request',
  mandatory_removal: 'mandatory-course removal',
  extra_hours: 'extra-hours request',
  exit_exam: 'exit-exam request',
  graduation_plan: 'graduation plan',
};
const REASON_LABELS = {
  probation: 'probation',
  failed_courses: 'failed courses',
  unattended_courses: 'unattended courses',
  undeclared_major: 'undeclared major',
  transfer: 'transfer',
};

// One student's status in a few lines, for the cover (and the original advisor when they are back).
//   summary: getAdvisingSummary(...) (reasons, allowance, workflow status, blocking step)
//   pendingRequestTypes: the dashboard's keys of requests waiting on a decision
export function buildHandoverSummary(student, summary, pendingRequestTypes = []) {
  const reasons = (summary.advisingReasons ?? []).map((r) => REASON_LABELS[r] ?? r).join(', ') || 'none recorded';
  const allowance = summary.allowance?.allowedHours != null ? `${summary.allowance.allowedHours} credit hours allowed` : 'no allowance this semester';
  const waiting = pendingRequestTypes.map((t) => REQUEST_LABELS[t] ?? t);
  return {
    studentId: student.studentId,
    fullName: student.fullName,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    advisingReasons: summary.advisingReasons ?? [],
    allowedHours: summary.allowance?.allowedHours ?? null,
    workflowStatus: summary.workflowStatus,
    blockingStep: summary.blockingStep,
    waitingRequests: pendingRequestTypes,
    bachelorEligible: Boolean(summary.bachelorEligibility?.eligible),
    text:
      `${student.fullName} (${student.studentId}), ${student.major} semester ${student.currentSemester}` +
      `${student.academicStanding === 'probation' ? ', on probation' : ''}. Advising reasons: ${reasons}; ${allowance}. ` +
      `Schedule: ${summary.workflowStatus}${summary.blockingStep && summary.blockingStep !== 'None' ? ` (next: ${summary.blockingStep})` : ''}. ` +
      (waiting.length ? `Waiting on a decision: ${waiting.join(', ')}.` : 'Nothing waiting on a decision.'),
  };
}

// What is kept of a report when the cover starts and when the leave ends
export const standingOf = ({ studentId, workflowStatus, waitingRequests }) => ({ studentId, workflowStatus, waitingRequests });

// What happened to one student between the two moments, in short sentences
function changesBetween(before, after) {
  const label = (type) => REQUEST_LABELS[type] ?? type;
  return [
    ...before.waitingRequests.filter((t) => !after.waitingRequests.includes(t)).map((t) => `The ${label(t)} is no longer waiting`),
    ...(before.workflowStatus === after.workflowStatus ? [] : [`Schedule: ${before.workflowStatus} → ${after.workflowStatus}`]),
    ...after.waitingRequests.filter((t) => !before.waitingRequests.includes(t)).map((t) => `A new ${label(t)} came in`),
  ];
}

// The step is the advisor's when the workflow says so ("Advisor must …", "Advisor or Coordinator must …")
const ADVISOR_STEP = /^Advisor (?:or Coordinator )?must /;

// The advisor is back: what changed while they were away, and who needs them now.
//   leave: an ended leave whose groups have coverName, before and after
//   report: today's handover report of the students who came back
// → { days, covers, total, changed, same, needs }. A student with no "before" (a cover that started
//   before it was recorded) is in neither changed nor same: it is not known.
export function buildReturnSummary(leave, report) {
  const now = new Map(report.map((r) => [r.studentId, r]));
  const changed = [];
  const same = [];
  for (const group of leave.groups) {
    for (const after of (group.after ?? []).filter((s) => now.has(s.studentId))) {
      const before = (group.before ?? []).find((s) => s.studentId === after.studentId);
      if (!before) continue;
      const row = { studentId: after.studentId, fullName: now.get(after.studentId).fullName, coverName: group.coverName };
      const changes = changesBetween(before, after);
      if (changes.length) changed.push({ ...row, changes });
      else same.push(row);
    }
  }
  const urgency = (r) => (r.waitingRequests.includes('slot_change') ? 2 : 0) + (r.academicStanding === 'probation' ? 1 : 0);
  const needs = report
    .filter((r) => ADVISOR_STEP.test(r.blockingStep ?? ''))
    .sort((a, b) => urgency(b) - urgency(a))
    .map((r) => {
      const step = r.blockingStep.replace(ADVISOR_STEP, '');
      return {
        studentId: r.studentId,
        fullName: r.fullName,
        onProbation: r.academicStanding === 'probation',
        step: step.charAt(0).toUpperCase() + step.slice(1),
      };
    });
  return {
    days: Math.max(1, Math.round((new Date(leave.endedAt) - new Date(leave.startDate)) / DAY)),
    covers: [...new Set(leave.groups.filter((g) => g.after?.length).map((g) => g.coverName))],
    total: report.length,
    changed,
    same,
    needs,
  };
}

const dayText = (date) =>
  new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' });

export const leaveMessages = {
  filed: (advisor, until) => ({
    title: 'Sick leave needs cover',
    message: `${advisor.fullName} is on sick leave until ${dayText(until)}. Choose who covers their advising students.`,
  }),
  offer: (advisor, count, until) => ({
    title: 'Cover request',
    message: `Can you cover ${count} advising student${count === 1 ? '' : 's'} of ${advisor.fullName} until ${dayText(until)}? Open Cover requests to accept or decline.`,
  }),
  coverStarted: (advisor, count, until) => ({
    title: 'You are covering advising students',
    message: `You now cover ${count} advising student${count === 1 ? '' : 's'} of ${advisor.fullName} until ${dayText(until)}. Their status report is under Cover requests.`,
  }),
  offerTaken: (advisor) => ({
    title: 'Cover request closed',
    message: `Another advisor has taken the cover of ${advisor.fullName}'s students. No action is needed.`,
  }),
  accepted: (cover, advisor, count) => ({
    title: 'Cover accepted',
    message: `${cover.fullName} accepted to cover ${count} student${count === 1 ? '' : 's'} of ${advisor.fullName}.`,
  }),
  allDeclined: (advisor) => ({
    title: 'Cover declined by everyone',
    message: `Every advisor declined to cover a group of ${advisor.fullName}'s students. Offer it to other advisors.`,
  }),
  studentStarted: (cover, advisor, until) => ({
    title: 'You have a temporary advisor',
    message: `${advisor.fullName} is on leave, so ${cover.fullName} (${cover.gucEmail}) is your advisor until ${dayText(until)}.`,
  }),
  studentExtended: (cover, until) => ({
    title: 'Your temporary advisor stays longer',
    message: `${cover.fullName} stays your advisor until ${dayText(until)}.`,
  }),
  studentEnded: (advisor) => ({
    title: 'Your advisor is back',
    message: `${advisor.fullName} is back and is your advisor again.`,
  }),
  coverEnded: (advisor, count) => ({
    title: 'Cover ended',
    message: `${advisor.fullName} is back: their ${count} student${count === 1 ? ' is' : 's are'} no longer yours.`,
  }),
  advisorBack: (count) => ({
    title: 'Welcome back',
    message: `Your ${count} advising student${count === 1 ? ' is' : 's are'} yours again. Their status report is under Sick leave.`,
  }),
  extendedForCover: (advisor, until) => ({
    title: 'Cover extended',
    message: `${advisor.fullName}'s sick leave now ends on ${dayText(until)}; you keep covering their students until then.`,
  }),
};
