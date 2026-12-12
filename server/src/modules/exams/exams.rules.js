// Rules: pure exam-schedule and exam-clash rules. Plain input in, answer out; no database.
//
// Each term has three exam schedules: midterms, finals and final make-ups (in the first week of the
// next semester). A course has one exam of each kind, sat together by every major and group that
// takes it. Normal students never clash (their semester's exams are planned together); advising
// students take courses of several semesters, so two of their exams can be at the same time.
// A clash is solved in one of these ways, all already offered to every student:
//   - back-to-back: both exams one after the other, supervised in a hall (at most 4 hours for
//     midterms, 6 hours for finals: two exams)
//   - a midterm is sat on the day of that course's final (the alternate midterm)
//   - a final is sat in the make-up finals, in the first week of the next semester

export const EXAM_KINDS = ['midterm', 'final', 'makeup'];
export const CLASH_KINDS = ['midterm', 'final']; // make-ups are not checked for clash cases
export const KIND_LABEL = { midterm: 'Midterm', final: 'Final', makeup: 'Make-up final' };
export const DEFAULT_DURATION = { midterm: 120, final: 180, makeup: 180 }; // minutes
// Back-to-back: the total exam time (the supervised break between them is not counted)
export const BACK_TO_BACK_LIMIT = { midterm: 240, final: 360 };
// A choice must be made at least this many days before the clashing exams
export const CHOICE_DEADLINE_DAYS = 3;
// An open case is reminded once this many days (or fewer) are left to choose
export const REMINDER_DAYS_BEFORE_DEADLINE = 2;
// From this semester on, a student is in the last year of the bachelor (make-up warning)
export const LAST_YEAR_SEMESTER = 7;

export const CASE_STATUSES = ['Open', 'Awaiting approval', 'Arranged', 'Resolved'];

// --- Times ------------------------------------------------------------------------------------

export function toMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

// "09:00" + 120 -> "11:00"
export function endTime(startTime, durationMinutes) {
  const end = toMinutes(startTime) + durationMinutes;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}

// An alternate midterm uses the same duration as a scheduled midterm and must finish
// one hour before its course's final starts.
export function alternateMidtermSlot(final, durationMinutes = DEFAULT_DURATION.midterm) {
  const endMinutes = toMinutes(final.startTime) - 60;
  const startMinutes = endMinutes - durationMinutes;
  if (startMinutes < 0) return null;
  const format = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  return { date: final.date, startTime: format(startMinutes), endTime: format(endMinutes), durationMinutes };
}

// "13:45" -> "1:45 PM"
export function to12Hour(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};
export const addDays = (date, days) => new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);

// Two exams overlap when they are on the same day and their times overlap (back-to-back is fine)
export function examsOverlap(a, b) {
  if (a.date !== b.date) return false;
  const aStart = toMinutes(a.startTime);
  const bStart = toMinutes(b.startTime);
  return aStart < bStart + b.durationMinutes && bStart < aStart + a.durationMinutes;
}

// --- Clashes ----------------------------------------------------------------------------------

const idOf = (exam) => String(exam.id ?? exam._id);
export const pairKey = (a, b) => [idOf(a), idOf(b)].sort().join('|');
export const groupKey = (exams) => exams.map(idOf).sort().join('|');

// One student's exams -> the groups of exams that overlap one another (each group has 2 or more).
// Exams that overlap through a third one are one group (A with B, B with C: A, B, C).
export function clashGroups(exams) {
  const seen = new Set();
  const groups = [];
  for (const exam of exams) {
    if (seen.has(idOf(exam))) continue;
    const group = [];
    const queue = [exam];
    seen.add(idOf(exam));
    while (queue.length) {
      const current = queue.shift();
      group.push(current);
      for (const other of exams) {
        if (!seen.has(idOf(other)) && examsOverlap(current, other)) {
          seen.add(idOf(other));
          queue.push(other);
        }
      }
    }
    if (group.length > 1) groups.push(group.sort((a, b) => a.courseCode.localeCompare(b.courseCode)));
  }
  return groups;
}

// Clashes inside a curriculum cohort (a major and semester whose students take both courses): the
// schedule itself is wrong for normal students. exams: [{ id, courseCode, date, startTime,
// durationMinutes, cohorts: [{ major, semester }] }] -> [{ key, major, semester, exams: [a, b] }]
export function cohortClashes(exams) {
  const clashes = [];
  for (let i = 0; i < exams.length; i++) {
    for (let j = i + 1; j < exams.length; j++) {
      const [a, b] = [exams[i], exams[j]];
      if (!examsOverlap(a, b)) continue;
      for (const cohort of a.cohorts ?? []) {
        if ((b.cohorts ?? []).some((c) => c.major === cohort.major && c.semester === cohort.semester)) {
          clashes.push({ key: `${cohort.major}-${cohort.semester}|${pairKey(a, b)}`, ...cohort, exams: [a, b] });
        }
      }
    }
  }
  return clashes;
}

// The exams of the same major and semester an exam would overlap if it were put at its time: an
// exam may never clash for a whole cohort (common courses carry every cohort that takes them)
export function cohortConflicts(candidate, exams) {
  const others = exams.filter((e) => String(e.id) !== String(candidate.id));
  return cohortClashes([candidate, ...others])
    .filter((c) => c.exams.includes(candidate))
    .map((c) => ({ major: c.major, semester: c.semester, exam: c.exams.find((e) => e !== candidate) }));
}

export const cohortConflictText = (conflicts) =>
  conflicts.map((c) => `${c.major} semester ${c.semester} already has ${c.exam.courseCode} at that time`);

// Clashes of real students. registrations: [{ student, courseIds }]; exams of one kind.
// -> [{ key, student, exams: [...] }] (one entry per group of overlapping exams)
export function studentClashes(registrations, exams) {
  const examOf = new Map(exams.map((e) => [String(e.courseId), e]));
  const clashes = [];
  for (const reg of registrations) {
    const own = reg.courseIds.map((id) => examOf.get(String(id))).filter(Boolean);
    for (const group of clashGroups(own)) {
      clashes.push({ key: `${reg.student}|${groupKey(group)}`, student: reg.student, exams: group });
    }
  }
  return clashes;
}

// The exams with two of them exchanging their day and start time (each keeps its own length)
export function swapTimes(exams, firstId, secondId) {
  const first = exams.find((e) => idOf(e) === String(firstId));
  const second = exams.find((e) => idOf(e) === String(secondId));
  return exams.map((e) => {
    if (e === first) return { ...e, date: second.date, startTime: second.startTime };
    if (e === second) return { ...e, date: first.date, startTime: first.startTime };
    return e;
  });
}

// What a swap changes: the clashes it creates and the ones it fixes (by key)
export function clashDiff(before, after) {
  const beforeKeys = new Set(before.map((c) => c.key));
  const afterKeys = new Set(after.map((c) => c.key));
  return {
    created: after.filter((c) => !beforeKeys.has(c.key)),
    fixed: before.filter((c) => !afterKeys.has(c.key)),
  };
}

// --- Clash cases ------------------------------------------------------------------------------

// The arranged alternate midterms that a schedule would break: each is sat on its course's final
// day, which must still exist and hold no other exam of the student. Pure: the arranged midterm
// cases, the registrations ({ student, courseIds }) and the term's midterms and finals as they would be.
export function alternateMidtermConflicts({ cases, registrations, midterms, finals }) {
  const finalByCourse = new Map(finals.map((e) => [String(e.courseId), e]));
  const conflicts = [];
  for (const c of cases) {
    if (caseStatus(c) !== 'Arranged') continue;
    const courses = new Set(registrations.find((r) => String(r.student) === String(c.student))?.courseIds ?? []);
    for (const m of (c.choice.moved ?? []).filter((x) => x.kind === 'alternate_midterm')) {
      const final = finalByCourse.get(String(m.course));
      if (!final) {
        conflicts.push({ student: c.student, courseCode: m.courseCode, day: null, with: [] });
        continue;
      }
      const day = final.date;
      if (!alternateMidtermSlot(final, m.durationMinutes ?? DEFAULT_DURATION.midterm)) {
        conflicts.push({ student: c.student, courseCode: m.courseCode, day, with: ['a final that starts too early for the alternate midterm and one-hour break'] });
        continue;
      }
      const busy = [...finals, ...midterms].filter((e) => courses.has(String(e.courseId)) && e.date === day && String(e.courseId) !== String(m.course));
      if (busy.length) conflicts.push({ student: c.student, courseCode: m.courseCode, day, with: busy.map((e) => e.courseCode) });
    }
  }
  return conflicts;
}

// The conflicts a change adds (those already there before are not blamed on it)
export const newConflicts = (before, after) => {
  const key = (c) => `${c.student}|${c.courseCode}|${c.day}`;
  const seen = new Set(before.map(key));
  return after.filter((c) => !seen.has(key(c)));
};

export const arrangementConflictText = (conflicts, nameOf = () => 'A student') =>
  conflicts.map((a) => (a.day
    ? `${nameOf(a.student)}'s alternate ${a.courseCode} midterm would fall on ${a.day} with ${a.with.join(', ')}`
    : `${nameOf(a.student)}'s alternate ${a.courseCode} midterm is sat on the day of the ${a.courseCode} final, which would no longer exist`));

// A case's status is never stored: no choice yet -> Open; a back-to-back choice not yet approved
// -> Awaiting approval; otherwise -> Arranged
export function caseStatus(clashCase) {
  if (clashCase.resolvedAt) return 'Resolved'; // the schedule changed and the exams no longer clash
  if (!clashCase.choice) return 'Open';
  if (clashCase.choice.needsApproval && !clashCase.decision) return 'Awaiting approval';
  return 'Arranged';
}

// The last moment a choice can be made: CHOICE_DEADLINE_DAYS before the clashing exams' day
// (exams: the case's exams; date YYYY-MM-DD) -> a YYYY-MM-DD day (choices are open until it ends)
export function choiceDeadline(exams) {
  const first = exams.map((e) => e.date).sort()[0];
  return addDays(first, -CHOICE_DEADLINE_DAYS);
}

export const choiceOpen = (exams, today) => today <= choiceDeadline(exams);

export function reminderDue(clashCase, exams, today) {
  if (caseStatus(clashCase) !== 'Open' || clashCase.reminderSentAt) return false;
  const deadline = choiceDeadline(exams);
  return today <= deadline && dayNumber(deadline) - dayNumber(today) <= REMINDER_DAYS_BEFORE_DEADLINE;
}

const hours = (minutes) => `${minutes / 60} hour${minutes === 60 ? '' : 's'}`;

// Every way to solve one clash, with what blocks it and what the student should know.
//   kind: 'midterm' | 'final'; clashExams: the case's exams (each { courseId, courseCode, date,
//   startTime, durationMinutes });
//   studentExams: all the student's midterm and final exams this term (to check the new day);
//   finalOf / makeupOf: Map courseId -> that course's final / make-up exam (or undefined);
//   otherMakeups: the make-up exams the student already sits (from other arranged cases);
//   requiredBy: Map courseId -> codes of the courses that need it as a prerequisite;
//   lastYear: the student is in the last year of the bachelor
// -> [{ id, moved: [{ courseId, courseCode, kind, date, startTime, durationMinutes? }], backToBack: [codes] | null,
//      totalMinutes, needsApproval, valid, blockers, warnings }]
// A plan moves some courses to their alternative and sits the rest at their time: at most two stay
// (two together means back-to-back), and at least one stays.
export function resolutionPlans({ kind, clashExams, studentExams = [], finalOf = new Map(), makeupOf = new Map(), otherMakeups = [], requiredBy = new Map(), lastYear = false }) {
  const plans = [];
  const n = clashExams.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const moved = clashExams.filter((_, i) => mask & (1 << i));
    const staying = clashExams.filter((_, i) => !(mask & (1 << i)));
    if (!staying.length || staying.length > 2) continue;
    plans.push(buildPlan({ kind, moved, staying, studentExams, finalOf, makeupOf, otherMakeups, requiredBy, lastYear }));
  }
  // The back-to-back plan (nothing moved) when there are exactly two exams
  if (n === 2) plans.unshift(buildPlan({ kind, moved: [], staying: clashExams, studentExams, finalOf, makeupOf, otherMakeups, requiredBy, lastYear }));
  return plans;
}

function buildPlan({ kind, moved, staying, studentExams, finalOf, makeupOf, otherMakeups, requiredBy, lastYear }) {
  const blockers = [];
  const warnings = [];
  const movedTo = [];

  // The exams that stay: two of them means back-to-back, within the limit
  const totalMinutes = staying.reduce((sum, e) => sum + e.durationMinutes, 0);
  const backToBack = staying.length === 2 ? staying.map((e) => e.courseCode) : null;
  if (backToBack && totalMinutes > BACK_TO_BACK_LIMIT[kind]) {
    blockers.push(`${backToBack.join(' and ')} take ${hours(totalMinutes)} together, more than the ${hours(BACK_TO_BACK_LIMIT[kind])} allowed back-to-back`);
  }

  for (const exam of moved) {
    const key = String(exam.courseId);
    if (kind === 'midterm') {
      // The alternate midterm is on the day of the same course's final
      const final = finalOf.get(key);
      if (!final) {
        blockers.push(`${exam.courseCode} has no final in the schedule yet, so its alternate midterm day is not known`);
        continue;
      }
      const slot = alternateMidtermSlot(final);
      if (!slot) {
        blockers.push(`${exam.courseCode}'s final starts too early to fit its alternate midterm and the one-hour break before it`);
        continue;
      }
      movedTo.push({ courseId: exam.courseId, courseCode: exam.courseCode, kind: 'alternate_midterm', ...slot });
      // Any other exam that day (besides this course's own final) would make the day too heavy
      const busy = studentExams.filter((e) => e.date === final.date && !(String(e.courseId) === key && e.kind === 'final'));
      for (const other of busy) blockers.push(`On ${final.date} you already sit the ${other.courseCode} ${KIND_LABEL[other.kind].toLowerCase()}`);
      warnings.push(`On ${final.date} you sit both the ${exam.courseCode} midterm and the ${exam.courseCode} final`);
    } else {
      // The final moves to the make-up finals, in the first week of the next semester
      const makeup = makeupOf.get(key);
      if (!makeup) {
        blockers.push(`${exam.courseCode} has no make-up final in the schedule yet`);
        continue;
      }
      movedTo.push({ courseId: exam.courseId, courseCode: exam.courseCode, kind: 'makeup', date: makeup.date, startTime: makeup.startTime, durationMinutes: makeup.durationMinutes });
      warnings.push(`Your ${exam.courseCode} grade comes after the make-up week; your GPA and standing are updated then`);
      const needs = requiredBy.get(key) ?? [];
      if (needs.length) warnings.push(`${exam.courseCode} is a prerequisite of ${needs.join(', ')}: registering them next term may wait for this grade`);
      if (lastYear) warnings.push('You are in your last year: a make-up final can delay your graduation');
    }
  }

  // Make-ups of this plan must not overlap each other or the student's other make-ups
  const makeups = movedTo.filter((m) => m.kind === 'makeup').map((m) => ({ ...makeupOf.get(String(m.courseId)), courseCode: m.courseCode }));
  for (let i = 0; i < makeups.length; i++) {
    for (const other of [...makeups.slice(i + 1), ...otherMakeups]) {
      if (examsOverlap(makeups[i], other)) blockers.push(`The ${makeups[i].courseCode} and ${other.courseCode} make-up finals are at the same time`);
    }
  }
  // Two alternate midterms on the same day would be two finals and two midterms in one day
  const altDays = movedTo.filter((m) => m.kind === 'alternate_midterm').map((m) => m.date);
  if (new Set(altDays).size < altDays.length) blockers.push('Two of the alternate midterms fall on the same day');

  const ids = moved.map((e) => String(e.courseId)).sort();
  return {
    id: ids.length ? ids.join(',') : 'back-to-back',
    moved: movedTo,
    backToBack,
    totalMinutes: backToBack ? totalMinutes : null,
    needsApproval: Boolean(backToBack),
    valid: blockers.length === 0,
    blockers,
    warnings,
  };
}

// A short line describing a plan, e.g. "CSEN 401 and MATH 203 back-to-back" or
// "CSEN 401 midterm on its final day"
export function describePlan(plan, kind) {
  const parts = [];
  if (plan.backToBack) parts.push(`${plan.backToBack.join(' and ')} back-to-back (${hours(plan.totalMinutes)})`);
  for (const m of plan.moved) {
    if (m.kind === 'makeup') parts.push(`${m.courseCode} final in the make-up week (${m.date})`);
    // An alternate midterm arranged before it had its own time has no startTime: just its day
    else if (!m.startTime) parts.push(`${m.courseCode} midterm on its final day (${m.date})`);
    else parts.push(`${m.courseCode} midterm on its final day (${m.date}) at ${m.startTime}-${endTime(m.startTime, m.durationMinutes ?? DEFAULT_DURATION.midterm)}`);
  }
  return parts.join('; ') || `${KIND_LABEL[kind]}s as scheduled`;
}

// --- Messages ---------------------------------------------------------------------------------

const BRAND = 'Advisely';
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function examLine(exam) {
  const kind = exam.kind ? ` ${KIND_LABEL[exam.kind].toLowerCase()}` : '';
  return `${exam.courseCode}${kind} on ${exam.date} at ${to12Hour(exam.startTime)}`;
}

export const notificationText = {
  opened: ({ kind, exams, deadline }) => ({
    title: `${KIND_LABEL[kind]} clash: ${exams.map((e) => e.courseCode).join(' and ')}`,
    message: `${exams.map(examLine).join(' and ')} are at the same time. Choose how to sit them by ${deadline}: back-to-back, or the alternative.`,
  }),
  awaitingApproval: ({ kind, student, plan }) => ({
    title: `Back-to-back ${KIND_LABEL[kind].toLowerCase()}s to approve`,
    message: `${student.fullName} (${student.studentId}) asks to sit ${plan.backToBack.join(' and ')} back-to-back. Assign a hall to approve it.`,
  }),
  arranged: ({ kind, summary }) => ({ title: `${KIND_LABEL[kind]} clash arranged`, message: summary }),
  rejected: ({ kind, note }) => ({
    title: `${KIND_LABEL[kind]} back-to-back not approved`,
    message: `The coordinator did not approve sitting the exams back-to-back${note ? `: ${note}` : ''}. Please choose another way.`,
  }),
  resolved: ({ kind, exams }) => ({
    title: `${KIND_LABEL[kind]} clash solved by a schedule change`,
    message: `${exams.map((e) => e.courseCode).join(' and ')} are no longer at the same time. Check your exam timetable for the new times.`,
  }),
  arrangementMoved: ({ kind, summary }) => ({
    title: `${KIND_LABEL[kind]} arrangement updated`,
    message: `The exam schedule changed; your arrangement is now: ${summary}.`,
  }),
  examChanged: ({ exam, before, after }) => {
    const label = `${exam.courseCode} ${KIND_LABEL[exam.kind].toLowerCase()}`;
    if (!after) return { title: `${label} removed`, message: `The ${label} on ${before.date} at ${to12Hour(before.startTime)} was removed from the schedule.` };
    if (!before) return { title: `${label} added`, message: `The ${label} is on ${after.date} at ${to12Hour(after.startTime)}.` };
    return { title: `${label} moved`, message: `The ${label} is now on ${after.date} at ${to12Hour(after.startTime)} (it was on ${before.date} at ${to12Hour(before.startTime)}).` };
  },
  reminder: ({ kind, exams, deadline }) => ({
    title: `Choose how to sit your ${KIND_LABEL[kind].toLowerCase()} clash`,
    message: `${exams.map((e) => e.courseCode).join(' and ')} are still at the same time. Choose by ${deadline}.`,
  }),
};

// The confirmation email once a clash is arranged
export function arrangedEmail({ student, kind, summary, hall }) {
  const paragraphs = [
    `Dear ${student.fullName} (${student.studentId}),`,
    `Your ${KIND_LABEL[kind].toLowerCase()} clash is arranged: ${summary}.`,
    ...(hall ? [`Back-to-back exams are sat in ${hall}. You stay supervised between the two exams.`] : []),
    'Your personal exam timetable in the app shows every exam with this arrangement.',
  ];
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;">${escapeHtml(p)}</p>`).join('');
  return {
    subject: `${KIND_LABEL[kind]} clash arranged`,
    text: `${paragraphs.join('\n\n')}\n\n${BRAND}\n`,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background-color:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:8px;"><tr><td style="padding:32px;"><p style="margin:0 0 24px;font-size:20px;font-weight:bold;">${BRAND}</p>${body}</td></tr></table></td></tr></table></body></html>`,
  };
}
