// Rules: pure chatbot logic. Plain input in, answer out: no database, no HTTP, no LangChain.
// Which tools and pages each student type gets, the links an answer may carry, the knowledge-base
// format, the facts about the student the assistant is told, and how tool results are trimmed.
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import { DEADLINE_FIELDS, getTermPhase, isBeforeDeadline } from '../academicTerms/academicTerms.rules.js';
import { calcAllowance } from '../advising/advising.rules.js';
import { BLOCKING_STEP } from '../student_list/constants/workflowStatus.js';
import { describeSlot } from '../room-bookings/room-bookings.rules.js';

export const STUDENT_TYPES = ['normal', 'advising'];
// Who a page, a tool or a knowledge-base entry is for
export const AUDIENCES = [...STUDENT_TYPES, 'both'];

export const MAX_MESSAGE_LENGTH = 1000;
export const MAX_PAGE_PATH_LENGTH = 200;
// Earlier messages of the same chat sent to the model with each question (the rest stay stored, not
// sent). Only that chat's: another tab's or device's questions never reach the model
export const HISTORY_FOR_MODEL = 10;
// Messages kept per chat; older ones are dropped
export const MAX_STORED_MESSAGES = 50;
// A chat is deleted this many days after its last message
export const CONVERSATION_DAYS = 30;
// Questions a student may ask per minute (each one costs a model call)
export const MESSAGES_PER_MINUTE = 10;
// The knowledge-base search (knowledge/retriever.js), as measured in docs/CHATBOT_RETRIEVAL_EVAL.md:
// at most this many entries reach the prompt, and only those within KB_MARGIN cosine of the best
// one (a clear best match goes alone, close ones go together)
export const KB_MAX_RESULTS = 5;
export const KB_MARGIN = 0.04;
// Share of the meaning (dense) score in the final score; the rest is the words (BM25) score
export const KB_DENSE_WEIGHT = 0.7;
// Without Chroma the search uses the words alone, and sends this many entries
export const KB_WORDS_ONLY_RESULTS = 3;
// A question shorter than this many words is searched together with the student's previous message
export const FOLLOW_UP_MAX_WORDS = 6;
// An entry must fit the embedding model's 512-token input, with room for the title and questions
export const MAX_KB_ENTRY_WORDS = 300;

// Whether something for this audience (a page, a tool, a knowledge-base entry) is for this student type
export const forAudience = (audience, studentType) => audience === 'both' || audience === studentType;

// ---------- Tools and pages per student type ----------

// Each tool's audience: a normal student never gets the finance or academic-record tools, an
// advising student never gets the swap tool (swaps are for standard groups only)
export const TOOL_AUDIENCE = {
  get_terms: 'both',
  get_my_timetable: 'both',
  get_my_courses: 'both',
  get_course_details: 'both',
  get_course_catalogue: 'both',
  get_notifications: 'both',
  get_swap_options: 'normal',
  get_my_slot_changes: 'advising',
  get_my_requests: 'advising',
  get_payment_requests: 'advising',
  get_payment_history: 'advising',
  get_wallet: 'advising',
  get_academic_history: 'advising',
  get_transcript: 'advising',
  get_graduation_plan: 'advising',
  get_my_preferences: 'advising',
  get_living_plan: 'advising',
  what_if_living_plan: 'advising',
  preview_living_plan_path: 'advising',
  // Study rooms are for every student; only advising students have an advisor to message
  find_free_rooms: 'both',
  get_my_room_bookings: 'both',
  propose_room_booking: 'both',
  draft_advisor_message: 'advising',
  // The student's own Google Calendar, once connected on My schedule
  get_my_google_calendar: 'both',
  propose_calendar_event: 'both',
  // The semester at a glance: classes, exams and their own calendar events, week by week
  get_semester_load: 'both',
  // Exams: every student has an exam timetable; only advising students have clash cases
  get_my_exam_timetable: 'both',
  propose_exams_to_calendar: 'both',
  get_my_exam_clashes: 'advising',
  get_exam_clash_options: 'advising',
  propose_exam_clash_choice: 'advising',
  propose_exam_clash_withdraw: 'advising',
};

export const toolNamesFor = (studentType) =>
  Object.keys(TOOL_AUDIENCE).filter((name) => forAudience(TOOL_AUDIENCE[name], studentType));

// What the widget says while a tool runs ("Checking your schedule…"), by the kind of data it reads.
// The stream sends these keys, never tool names; the widget owns the words and the animation.
export const TOOL_ACTIVITY = {
  get_my_timetable: 'schedule',
  get_my_courses: 'schedule',
  get_course_details: 'schedule',
  get_terms: 'terms',
  get_course_catalogue: 'catalogue',
  get_notifications: 'notifications',
  get_swap_options: 'swaps',
  get_my_slot_changes: 'requests',
  get_my_requests: 'requests',
  get_payment_requests: 'payments',
  get_payment_history: 'payments',
  get_wallet: 'payments',
  get_academic_history: 'record',
  get_transcript: 'record',
  get_graduation_plan: 'record',
  get_my_preferences: 'record',
  get_living_plan: 'plan',
  what_if_living_plan: 'plan',
  preview_living_plan_path: 'plan',
  find_free_rooms: 'rooms',
  get_my_room_bookings: 'rooms',
  propose_room_booking: 'rooms',
  draft_advisor_message: 'message',
  get_my_google_calendar: 'calendar',
  propose_calendar_event: 'calendar',
  get_semester_load: 'calendar',
  get_my_exam_timetable: 'exams',
  propose_exams_to_calendar: 'calendar',
  get_my_exam_clashes: 'exams',
  get_exam_clash_options: 'exams',
  propose_exam_clash_choice: 'exams',
  propose_exam_clash_withdraw: 'exams',
};

// A tool added without an activity still shows something sensible ("Checking your information…")
export const toolActivity = (name) => TOOL_ACTIVITY[name] ?? 'information';

// The pages (knowledge/sitePages.js) this student may open
export const pagesFor = (pages, studentType) => pages.filter((page) => forAudience(page.audience, studentType));

// ---------- Terms ----------

const time = (value) => new Date(value).getTime();

// The term running now, else the next one to start; null when there is neither
export function pickCurrentTerm(terms = [], now = new Date()) {
  const at = now.getTime();
  const running = terms.find((term) => time(term.startDate) <= at && at <= time(term.endDate));
  if (running) return running;
  return (
    terms
      .filter((term) => time(term.startDate) > at)
      .sort((a, b) => time(a.startDate) - time(b.startDate))[0] ?? null
  );
}

// The first term that starts once the given one has ended; null when there is none
export function nextTermAfter(terms = [], term) {
  if (!term) return null;
  return (
    terms
      .filter((candidate) => String(candidate._id) !== String(term._id) && time(candidate.startDate) >= time(term.endDate))
      .sort((a, b) => time(a.startDate) - time(b.startDate))[0] ?? null
  );
}

const TERM_DATE_FIELDS = [
  'startDate',
  'registrationStartDate',
  'registrationEndDate',
  'advisingDeadline',
  'swapDeadline',
  'teachingStartDate',
  'teachingEndDate',
  'endDate',
];

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// The teaching week the home page shows ("Week 12 of 15"), worked out exactly as teachingProgress in
// client/src/pages/home/homeRules.js (a test checks they agree): the weeks from teaching start to
// teaching end, rounded up. The assistant is given these numbers so it never counts weeks from the
// dates itself (counting both end dates gave 16 where the home page says 15). Null without the dates
export function teachingWeeks(term, now = new Date()) {
  if (!term?.teachingStartDate || !term?.teachingEndDate) return null;
  const start = time(term.teachingStartDate);
  const end = time(term.teachingEndDate);
  const totalWeeks = Math.max(1, Math.ceil((end - start) / WEEK_MS));
  const at = now.getTime();
  if (at < start) return { status: 'not started', totalWeeks };
  if (at > end) return { status: 'finished', totalWeeks };
  return { status: 'teaching', week: Math.min(totalWeeks, Math.floor((at - start) / WEEK_MS) + 1), totalWeeks };
}

// A term as the assistant sees it: its Cairo calendar dates, where it is now, its teaching week, and
// which deadline-guarded actions are still open (true / false; null when the term has no such date)
export function describeTerm(term, now = new Date()) {
  if (!term) return null;
  const dates = Object.fromEntries(
    TERM_DATE_FIELDS.filter((key) => term[key]).map((key) => [key, cairoCalendarDate(new Date(term[key]))])
  );
  const stillOpen = Object.fromEntries(
    Object.entries(DEADLINE_FIELDS).map(([type, field]) => [type, term[field] ? isBeforeDeadline(term, type, now) : null])
  );
  return {
    name: term.name,
    season: term.season,
    academicYear: term.academicYear,
    phase: getTermPhase(term, now),
    teaching: teachingWeeks(term, now),
    dates,
    stillOpen,
  };
}

// "Monday 7 December 2026", in Cairo: the assistant needs today to answer "tomorrow" or "next week"
export function cairoToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(now);
}

// ---------- The conversation ----------

// The chat's last messages, only what the model needs. The model reads text only, so an answer
// that showed a proposal card (a room booking, a draft message) gets a note with its details, for
// follow-ups such as "make it shorter" or "another room then" (cardNote)
export const trimHistory = (messages = [], limit = HISTORY_FOR_MODEL) =>
  messages.slice(-limit).map(({ role, content, cards }) => {
    const notes = (cards ?? []).map(cardNote).filter(Boolean);
    return { role, content: notes.length ? `${content}\n\n${notes.join('\n')}` : content };
  });

// The student's previous question (their last message in the history), or undefined
export const lastUserMessage = (history = []) => [...history].reverse().find((message) => message.role === 'user')?.content;

// A page path that may hold parameters ("/schedule/courses/:courseCode") as an exact-match pattern
function pathPattern(path) {
  const parts = path.split('/').map((part) => (part.startsWith(':') ? '[^/]+' : escapeRegex(part)));
  return new RegExp(`^${parts.join('/')}$`);
}

// The page a path belongs to (the page the student is on), or null
export function pageAt(pages = [], path = '') {
  const clean = String(path).split(/[?#]/)[0];
  return pages.find((page) => pathPattern(page.path).test(clean)) ?? null;
}

const MARKDOWN_LINK = /\[([^\]\n]+)\]\(([^)\s]+)\)/g;

// A question the student can send by clicking: [label](#ask "the question"), or [label](#ask) to
// send the label. The widget turns it into a button; clicking it sends a normal chat message, so it
// goes through the guardrails and the rate limit like typed text.
export const MAX_ASK_LENGTH = 200;
const ASK_LINK = /\[([^\]\n]+)\]\(#ask(?:\s+"([^"\n]*)")?\)/g;
const ASK_HOLDER = /\u0000ask(\d+)\u0000/g;

const askLink = (label, question) => {
  const text = String(question ?? '').trim().slice(0, MAX_ASK_LENGTH).replace(/"/g, "'");
  return text && text !== label.trim() ? `[${label}](#ask "${text}")` : `[${label}](#ask)`;
};

// Takes the [label](/path) links out of an answer. Links to pages this student may open become
// buttons (links); every other link (an unknown page, another site) is dropped and only its label
// stays in the text, so the assistant can never send a student to a page that bounces them.
// Ask links ([label](#ask "question")) stay in the text, with the question cut to MAX_ASK_LENGTH.
export function extractLinks(text = '', pages = []) {
  const matchers = pages.map((page) => pathPattern(page.path));
  const links = [];
  const asks = [];
  const reply = String(text)
    .replace(ASK_LINK, (whole, label, question) => {
      asks.push(askLink(label, question));
      return `\u0000ask${asks.length - 1}\u0000`;
    })
    .replace(MARKDOWN_LINK, (whole, label, target) => {
      const path = target.split(/[?#]/)[0];
      const allowed = path.startsWith('/') && matchers.some((pattern) => pattern.test(path));
      if (allowed && !links.some((link) => link.to === path)) links.push({ label: label.trim(), to: path });
      return label;
    })
    .replace(ASK_HOLDER, (whole, index) => asks[Number(index)]);
  return { reply: reply.trim(), links };
}

// The page a tool's answer is about: an answer that used the tool always ends with a link to it,
// even when the model wrote none (e.g. the Live plan cards, then "Open the Live plan")
export const TOOL_PAGES = {
  get_living_plan: '/my-graduation-plan/living-plan',
  what_if_living_plan: '/my-graduation-plan/living-plan',
  preview_living_plan_path: '/my-graduation-plan/living-plan',
  get_my_exam_timetable: '/my-exams',
  get_my_exam_clashes: '/exam-clashes',
  get_exam_clash_options: '/exam-clashes',
};

// links plus the pages of the tools used (toolCalls: their names), each once, only pages the student
// may open (pages), after the ones the model wrote
export function withToolPages(links = [], toolCalls = [], pages = []) {
  const result = [...links];
  toolCalls.forEach((name) => {
    const page = pages.find((p) => p.path === TOOL_PAGES[name]);
    if (page && !result.some((link) => link.to === page.path)) result.push({ label: page.label, to: page.path });
  });
  return result;
}

// ---------- The student ----------

const STANDING_LABELS = { good_standing: 'Good academic standing', probation: 'Academic probation' };

const firstName = (fullName = '') => String(fullName).trim().split(/\s+/)[0] || 'the student';

// What the assistant is told about the student, from their profile (users.service getProfile).
// Only what answers need: the first name (not the full name, email or student ID), the type, the
// study details, the schedule status with what is blocking it, the allowance and the advisor.
export function studentFacts(profile, now = new Date()) {
  const advising = profile.studentType === 'advising';
  const lines = [
    `Today: ${cairoToday(now)} (Cairo time)`,
    `First name: ${firstName(profile.fullName)}`,
    `Student type: ${advising ? 'advising student' : 'normal student'}`,
    `Major: ${profile.major ?? 'not set'}`,
    `Current semester: ${profile.currentSemester ?? 'not set'}`,
    `Academic standing: ${STANDING_LABELS[profile.academicStanding] ?? profile.academicStanding ?? 'not set'}`,
  ];
  if (profile.scheduleStatus) {
    const blocking = BLOCKING_STEP[profile.scheduleStatus];
    lines.push(`Schedule status: ${profile.scheduleStatus}${blocking && blocking !== 'None' ? ` (waiting for: ${blocking})` : ''}`);
  }
  if (advising) {
    const allowance = calcAllowance(profile.currentSemester, profile.academicStanding);
    lines.push(`Credit-hour allowance per term: ${allowance == null ? 'none (semesters 1 and 2 have no allowance)' : `${allowance} hours`}`);
    const advisor = profile.assignedAdvisor;
    lines.push(`Assigned advisor: ${advisor ? `${advisor.fullName} (${advisor.gucEmail})` : 'none assigned yet'}`);
    const cover = profile.advisorCover;
    if (cover) {
      const until = cover.until ? ` until ${cairoCalendarDate(new Date(cover.until))}` : '';
      const coverFor = cover.coverFor ? `, covering for ${cover.coverFor.fullName}` : '';
      lines.push(`Temporary advisor (sick-leave cover${coverFor})${until}`);
    }
  }
  return lines.join('\n');
}

// ---------- The course catalogue ----------

// Up to this many matching courses, the catalogue tool gives each one's details; above it, one line
// per course (code, name, type, credit hours), so even the whole catalogue fits in one answer
export const CATALOGUE_DETAILS_UP_TO = 25;
// At most this many lines; past it the assistant is told to narrow the search
export const CATALOGUE_LIST_UP_TO = 120;

const COURSE_TYPE_LABELS = { core: 'core', elective: 'elective', huma: 'humanities' };
const courseTypeLabel = (type) => COURSE_TYPE_LABELS[type] ?? type;

// The courses recommended for a semester: of that major when one is given, else of any major
export function recommendedInSemester(courses = [], semester, major) {
  return courses.filter((course) =>
    (course.recommendedFor ?? []).some((entry) => entry.semester === semester && (!major || entry.major === major))
  );
}

// One catalogue course (courses.service listCourses, prerequisites populated) with what students ask about
export function catalogueCourse(course) {
  return {
    code: course.code,
    name: course.name,
    creditHours: course.creditHours,
    type: courseTypeLabel(course.courseType),
    recommendedFor: (course.recommendedFor ?? []).map(({ major, semester }) =>
      semester ? `${major} semester ${semester}` : `${major}, any semester`
    ),
    offeredIn: [...(course.offeringSeasons ?? [])],
    prerequisites: (course.prerequisites ?? []).map((prerequisite) => prerequisite?.code).filter(Boolean),
  };
}

const catalogueLine = (course) =>
  `${course.code} ${course.name}: ${courseTypeLabel(course.courseType)}, ${course.creditHours} credit hours`;

// What the catalogue tool answers for the matching courses (sorted by code): details for a few,
// one line each for many, and a note saying so, so the assistant knows how to ask for more
export function catalogueAnswer(courses = []) {
  const found = courses.length;
  if (!found) return { found, courses: [], note: 'No course in the catalogue matches this search.' };
  if (found <= CATALOGUE_DETAILS_UP_TO) return { found, courses: courses.map(catalogueCourse) };
  const cut = found > CATALOGUE_LIST_UP_TO ? ` (only the first ${CATALOGUE_LIST_UP_TO} by code)` : '';
  return {
    found,
    courses: courses.slice(0, CATALOGUE_LIST_UP_TO).map(catalogueLine),
    note:
      `Too many courses for details, so each is one line: code, name, type and credit hours${cut}. ` +
      'For prerequisites, recommended semesters and seasons, search again more narrowly (a code or name, a major and semester, a type or a season).',
  };
}

// ---------- The Live plan (tools/livingPlan.tools.js) ----------
// The model reads a short view of the plan-recovery response; the widget gets the whole response as
// a card and draws it with the Live plan page's own parts. So the path, the terms and "on time"
// the student sees are always the engine's, whatever the model writes around them.

// The last term of a timeline that has courses: where graduation happens
const graduationTermOf = (terms = []) =>
  [...terms].filter((term) => term.courses?.length).sort((a, b) => a.order - b.order).at(-1)?.name ?? null;

const termName = (term) => (term ? `${term.season} ${term.academicYear}` : null);

const optionForModel = (option) => ({
  kind: option.kind,
  term: option.name,
  academicYear: option.academicYear,
  season: option.season,
  graduationSemester: option.graduationSemester,
  graduatesOnTime: option.graduatesOnTime,
  bachelorEligible: option.bachelorEligible,
  recommended: option.recommended,
  movesLater: option.pushedCourses ?? [],
  swapsElectives: (option.swappedElectives ?? []).map(({ from, to }) => `${from} for ${to}`),
  extraHoursFeeEGP: option.extraHours?.fee ?? null,
  warnings: option.warnings ?? [],
});

// recovery: plan_recovery.service's response (getMyRecovery, previewMyRecovery, whatIfMyRecovery),
// or null when the student has no accepted plan
export function livingPlanForModel(recovery) {
  if (!recovery) return { livingPlan: null, note: 'No accepted graduation plan yet, so there is no Live plan.' };
  const { original, projected } = recovery;
  return {
    status: recovery.status,
    currentTerm: recovery.currentTerm?.name ?? null,
    acceptedPlan: {
      graduationTerm: graduationTermOf(original.terms),
      lastSemester: original.lastSemester,
      graduatesOnTime: original.graduatesOnTime,
    },
    newPath: {
      graduationTerm: graduationTermOf(projected.terms),
      lastSemester: projected.lastSemester,
      graduatesOnTime: projected.graduatesOnTime,
      bachelor: projected.bachelor
        ? {
            term: projected.bachelor.term?.name ?? null,
            eligible: projected.bachelor.eligible,
            missingCourses: projected.bachelor.missingCourses ?? [],
          }
        : null,
      warnings: projected.warnings ?? [],
    },
    issues: recovery.issues.map((issue) => ({
      courseCode: issue.courseCode,
      courseName: issue.courseName,
      reason: issue.reason,
      grade: issue.grade ?? null,
      plannedTerm: termName(issue.plannedTerm),
      waitsFor: issue.because ?? null,
      neededBy: (issue.neededBy ?? []).map((need) => `${need.courseCode} (${need.term})`),
      ...(issue.whatIf ? { whatIf: true } : {}),
      placedIn: issue.selected?.name ?? null,
      pickedBy: issue.selected ? (issue.chosen ? 'student' : 'recommended') : null,
      recommendation: issue.recommendation ?? null,
      options: issue.options.map(optionForModel),
      hints: issue.hints ?? [],
    })),
    pathSaved: Boolean(recovery.savedAt),
    seenByAdvisor: Boolean(recovery.acknowledgedAt),
    ...(recovery.whatIf ? { whatIfFailed: recovery.whatIf } : {}),
    ...(recovery.droppedChoices?.length ? { picksThatNoLongerFit: recovery.droppedChoices } : {}),
  };
}

// ---------- Study rooms (tools/rooms.tools.js) ----------
// The room-bookings module answers with every room of the slot (180 rows); the model only needs the
// free ones, so they are grouped by part and floor as one line each.

const slotTime = ({ startTime, endTime }) => `${startTime}–${endTime}`;

// What can be booked at all: the days (up to a week ahead, no Fridays), the GUC slots and their
// times, the buildings and the limits. options: room-bookings.service getOptions
export function roomOptionsForModel(options) {
  return {
    today: options.today,
    bookableDays: options.days.map(({ date, day }) => `${day} ${date}`),
    slots: options.periods.map((period) => ({ slot: period.number, time: slotTime(period) })),
    buildings: options.buildings.map(({ building, parts }) => `Building ${building}: parts ${parts.map(({ part }) => part).join(', ')}`),
    limits: {
      maxDaysAhead: options.limits.maxDaysAhead,
      maxBookingsPerDay: options.limits.maxBookingsPerDay,
      maxGroupSize: `${options.limits.maxGroupSize} students, the student included`,
    },
  };
}

// One slot's rooms: the free ones by part and floor ({ "C7 floor 2": "C7.201, C7.205" }), how many
// rooms are taken and why, and why the slot can't be booked (if it can't).
// availability: room-bookings.service getAvailability
export function freeRoomsForModel(availability) {
  const { date, day, period, canBook, blockers = [], myBooking, summary, rooms = [] } = availability;
  const free = new Map();
  for (const room of rooms) {
    if (room.status !== 'free') continue;
    const group = `${room.part} floor ${room.floor}`;
    if (!free.has(group)) free.set(group, []);
    free.get(group).push(room.code);
  }
  return {
    date,
    day,
    slot: period,
    time: slotTime(availability),
    canBook,
    ...(blockers.length ? { cannotBookBecause: blockers } : {}),
    ...(myBooking ? { youAlreadyBookedInThisSlot: myBooking } : {}),
    ...(summary
      ? { roomCounts: { free: summary.free, withAClass: summary.class, bookedByOthers: summary.booked, staffRooms: summary.staff } }
      : {}),
    freeRooms: Object.fromEntries([...free].map(([group, codes]) => [group, codes.join(', ')])),
  };
}

// The student's upcoming bookings (room-bookings.service listMyBookings): the room, when, who booked
// it and who else is in the group (by name, as the My bookings page shows them)
export function myBookingsForModel(bookings = [], viewerId) {
  if (!bookings.length) return { upcoming: [], note: 'No upcoming study-room bookings.' };
  return {
    upcoming: bookings.map((booking) => ({
      room: booking.room,
      when: describeSlot(booking),
      bookedBy: booking.isOrganizer ? 'you' : booking.organizer?.fullName ?? 'a classmate',
      groupSize: booking.members.length,
      withClassmates: booking.members.filter((member) => String(member.id) !== String(viewerId)).map((member) => member.fullName),
    })),
  };
}

// ---------- Exams and exam clashes (tools/exams.tools.js) ----------
// The model reads the exams.service answers without ids: a clash is named by its kind and one of its
// course codes, an option by the courses it moves. The ids stay on the server (the actions' input).

// "csen701", "CSEN 701" and " csen  701 " are the same course
export const courseCodeKey = (code = '') => String(code).replace(/\s+/g, '').toUpperCase();

const examTime = ({ startTime, endTime }) => (startTime ? `${startTime}-${endTime}` : 'time not set: on the day of its final');

// The student's exam timetable (exams.service getTimetable) for the model
export function examTimetableForModel(timetable) {
  const rows = timetable.rows ?? [];
  return {
    term: timetable.term?.name,
    today: timetable.today,
    published: timetable.published ?? [],
    ...(timetable.published?.length ? {} : { note: "This term's exam schedule is not published yet, so there are no exams to show." }),
    openClashes: timetable.openClashes ?? 0,
    exams: rows.map((row) => ({
      course: row.courseCode,
      name: row.courseName,
      exam: row.label,
      date: row.date,
      time: examTime(row),
      ...(row.note ? { note: row.note } : {}),
      ...(row.arrangement ? { arrangement: row.arrangement } : {}),
    })),
  };
}

const clashExam = (exam) => ({ course: exam.courseCode, name: exam.courseName, date: exam.date, time: examTime(exam) });

// The student's clash cases (exams.service listCases) for the model
export function examClashesForModel(cases = []) {
  if (!cases.length) return { clashes: [], note: 'No exam clashes.' };
  return {
    clashes: cases.map((c) => ({
      kind: c.kind,
      term: c.term?.name,
      exams: c.exams.map(clashExam),
      status: c.status,
      deadlineToChoose: c.deadline,
      canChoose: c.canChoose,
      canWithdraw: c.canWithdraw,
      ...(c.choice ? { chosen: c.choice.summary, ...(c.choice.note ? { studentNote: c.choice.note } : {}) } : {}),
      ...(c.decision ? { approved: { hall: c.decision.hall, firstExam: c.decision.firstCourseCode } } : {}),
    })),
  };
}

// The student's clash of this kind that has this course (a course is in one clash per kind), or null
export function findClashByCourse(cases = [], kind, courseCode) {
  const key = courseCodeKey(courseCode);
  return cases.find((c) => c.kind === kind && c.exams.some((exam) => courseCodeKey(exam.courseCode) === key)) ?? null;
}

// The courses an option moves to their alternative, sorted (none: back-to-back)
const movedCodes = (plan) => (plan.moved ?? []).map((m) => m.courseCode).sort();

// One clash with its options (exams.service getCase) for the model
export function clashOptionsForModel(clash) {
  return {
    ...examClashesForModel([clash]).clashes[0],
    options: (clash.plans ?? []).map((plan) => ({
      moveCourses: movedCodes(plan),
      does: plan.summary,
      valid: plan.valid,
      ...(plan.blockers?.length ? { cannotBecause: plan.blockers } : {}),
      ...(plan.warnings?.length ? { warnings: plan.warnings } : {}),
      needsCoordinatorApproval: plan.needsApproval,
    })),
  };
}

// The option that moves exactly these courses ([] = back-to-back), or null
export function planByMovedCourses(plans = [], codes = []) {
  const wanted = codes.map(courseCodeKey).sort().join(',');
  return plans.find((plan) => movedCodes(plan).map(courseCodeKey).join(',') === wanted) ?? null;
}

// The timetable rows to add to Google Calendar: of these kinds and courses (all when not given), from
// today on. rows: exams.service getTimetable rows
export function pickExamRows(rows = [], { kinds = [], courseCodes = [] } = {}, today) {
  const codes = new Set(courseCodes.map(courseCodeKey));
  return rows.filter(
    (row) =>
      (!kinds.length || kinds.includes(row.kind)) &&
      (!codes.size || codes.has(courseCodeKey(row.courseCode))) &&
      (!today || row.date >= today)
  );
}

// Timetable rows as one-time calendar events. key: the exam at this day and time, so adding it again
// is skipped, and an exam that moved is added at its new time. A row without a time (an alternate
// midterm arranged before it had one) is an all-day event.
export function examRowsToEvents(rows = []) {
  return rows.map((row) => {
    const allDay = !row.startTime;
    return {
      title: `${row.courseCode} ${row.label}`,
      date: row.date,
      ...(allDay ? { allDay: true } : { startTime: row.startTime, endTime: row.endTime }),
      notes: [row.courseName, row.note].filter(Boolean).join('. '),
      key: `exam:${row.id}:${row.date}:${row.startTime ?? 'day'}`,
    };
  });
}

// ---------- Actions (actions/): what the assistant prepares and the student confirms ----------
// The model never books or sends anything. A tool checks a proposal with the module that owns it and
// saves it (chatbotAction.model.js); the widget shows it as a card; only the student's click on the
// card's button carries it out, once (POST /chatbot/actions/:actionId/confirm).

export const ACTION_KINDS = ['roomBooking', 'advisorMessage', 'calendarEvent', 'examEvents', 'examClashChoice', 'examClashWithdraw'];
// replaced: a newer proposal of the same kind in the same chat took its place ("make it shorter",
// "another room then"), so two versions can never both be confirmed
export const ACTION_STATUSES = ['proposed', 'running', 'done', 'failed', 'dismissed', 'replaced'];
// A proposal can be confirmed this long after it was made; after that the student asks again
export const PROPOSAL_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;

// What the card shows: proposed | running | done | failed | dismissed | replaced | expired. A proposal older
// than PROPOSAL_HOURS, or an action that no longer exists (null), is expired
export function actionStatus(action, now = new Date()) {
  if (!action) return 'expired';
  if (action.status !== 'proposed') return action.status;
  const age = new Date(now).getTime() - new Date(action.createdAt).getTime();
  return age > PROPOSAL_HOURS * HOUR_MS ? 'expired' : 'proposed';
}

export const isConfirmable = (action, now = new Date()) => actionStatus(action, now) === 'proposed';

const DONE_ALREADY = {
  roomBooking: 'This room is already booked: see My bookings',
  advisorMessage: 'This message was already sent',
  calendarEvent: 'This event was already added to your Google Calendar',
  examEvents: 'These exams were already added to your Google Calendar',
  examClashChoice: 'This way of sitting the exams was already chosen: see Exam clashes',
  examClashWithdraw: 'This request was already withdrawn',
};

// Why an action can't be confirmed (or discarded) any more: the 409's message
export function notConfirmableReason(action, now = new Date()) {
  const status = actionStatus(action, now);
  if (status === 'running') return 'This is already on its way';
  if (status === 'done') return DONE_ALREADY[action.kind] ?? 'This was already done';
  if (status === 'failed') return 'This could not be done. Ask the assistant again';
  if (status === 'dismissed') return 'This was discarded. Ask the assistant again';
  if (status === 'replaced') return 'A newer version replaced this one: use the latest card';
  if (status === 'expired') return 'This proposal expired. Ask the assistant again';
  return null;
}

// The card the widget draws for an action: in the answer that proposed it, after a confirmation,
// and in a reloaded chat with its live status. action: a ChatbotAction (plain object)
export function actionCard(action, now = new Date()) {
  return {
    type: 'action',
    variant: action.kind,
    actionId: String(action._id),
    status: actionStatus(action, now),
    details: action.details ?? {},
    ...(action.result ? { result: action.result } : {}),
    ...(action.error ? { error: action.error, errorDetails: action.errorDetails ?? [] } : {}),
  };
}

// A card saved in a chat, with its action's live state (actions: Map id -> ChatbotAction). Other
// cards are kept as they are; an action that is gone shows as expired
export function withLiveAction(card, actions, now = new Date()) {
  if (card?.type !== 'action') return card;
  const action = actions.get(String(card.actionId));
  return action ? actionCard(action, now) : { ...card, status: 'expired' };
}

// The action ids of a chat's cards
export const actionIdsOf = (messages = []) =>
  messages.flatMap((message) => (message.cards ?? []).filter((card) => card?.type === 'action').map((card) => String(card.actionId)));

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "Thursday 17 December 2026, 10:00-11:00 (Cairo time)" for a one-time calendar event
export function describeEventTime({ date, startTime, endTime }) {
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  return `${day}, ${startTime}-${endTime} (Cairo time)`;
}
// "midterm clash of CSEN 701 and MATH 203"
const clashWhat = ({ kind, exams = [] }) => `${kind} clash of ${exams.map((exam) => exam.courseCode).join(' and ')}`;
const groupText = (classmates = []) => (classmates.length ? `you and ${plural(classmates.length, 'classmate')} (${classmates.join(', ')})` : 'you');

// The line added to the chat once the student confirmed: what happened, in fixed words (never the
// model's), so the chat history the model reads next says it too
export function actionOutcomeText(action) {
  const { kind, status, details = {}, error } = action;
  if (kind === 'roomBooking') {
    const what = `room **${details.room}** on ${describeSlot(details)}`;
    if (status === 'done') {
      const email = details.classmates?.length ? 'Everyone in the group gets a confirmation email.' : 'You get a confirmation email.';
      return `Done: ${what} is booked for ${groupText(details.classmates)}. ${email}`;
    }
    return `The booking of ${what} did not go through: ${error}`;
  }
  if (kind === 'advisorMessage') {
    if (status === 'done') return `Done: your message was sent to ${details.to}. They get an email saying you wrote; the chat is on the Messages page.`;
    return `Your message to ${details.to} was not sent: ${error}`;
  }
  if (kind === 'calendarEvent') {
    const what = `**${details.title}** on ${describeEventTime(details)}`;
    if (status === 'done') return `Done: ${what} was added to the "${details.calendarName}" calendar in your Google Calendar.`;
    return `${what} was not added to your Google Calendar: ${error}`;
  }
  if (kind === 'examEvents') {
    if (status !== 'done') return `Your exams were not added to your Google Calendar: ${error}`;
    const added = action.result?.added?.length ?? 0;
    const skipped = action.result?.skipped?.length ?? 0;
    const parts = [added ? `${plural(added, 'exam')} added to the "${details.calendarName}" calendar in your Google Calendar` : 'nothing new was added'];
    if (skipped) parts.push(`${plural(skipped, 'exam')} ${skipped === 1 ? 'was' : 'were'} already there`);
    return `Done: ${parts.join('; ')}.`;
  }
  if (kind === 'examClashChoice') {
    const what = `${clashWhat(details)}: ${details.summary}`;
    if (status !== 'done') return `Your choice for ${what} did not go through: ${error}`;
    return details.needsApproval
      ? `Done: you asked to sit ${what}. It now waits for the coordinator's approval; you are told when they decide.`
      : `Done: ${what} is arranged. Your exam timetable shows it, and you get a confirmation email.`;
  }
  if (kind === 'examClashWithdraw') {
    if (status !== 'done') return `Your back-to-back request for ${clashWhat(details)} was not withdrawn: ${error}`;
    return `Done: your back-to-back request for ${clashWhat(details)} is withdrawn. Choose another way to sit them before ${details.deadline}.`;
  }
  return status === 'done' ? 'Done.' : `This did not go through: ${error}`;
}

// What the model reads once a tool prepared an action: what the card under its answer holds, and that
// nothing happened yet. The card itself (actionCard) goes to the widget, never to the model
export function proposalForModel(action) {
  const details = action.details ?? {};
  if (action.kind === 'roomBooking') {
    return {
      prepared: 'room booking',
      room: details.room,
      where: `building ${details.building}, part ${details.part}, floor ${details.floor}`,
      when: describeSlot(details),
      for: groupText(details.classmates),
      notBookedYet:
        'A card under your answer shows this booking with a "Book this room" button. Nothing is booked until the student presses it and confirms. Tell them so in one sentence, and never say the room is booked.',
    };
  }
  if (action.kind === 'examEvents') {
    return {
      prepared: `${plural(details.count ?? 0, 'exam')} for Google Calendar`,
      exams: (details.events ?? []).map((event) => `${event.title}: ${event.date} ${event.allDay ? '(all day)' : `${event.startTime}-${event.endTime}`}`),
      calendar: details.calendarName,
      notAddedYet:
        `A card under your answer lists these exams with an "Add to Google Calendar" button. Nothing is added until the student presses it and confirms; exams already in their calendar are skipped then. Tell them so in one sentence, don't list the exams again, and never say they were added.`,
    };
  }
  if (action.kind === 'examClashChoice') {
    return {
      prepared: `a way to sit the ${clashWhat(details)}`,
      choice: details.summary,
      ...(details.warnings?.length ? { warnings: details.warnings } : {}),
      afterConfirming: details.needsApproval ? "it waits for the coordinator's approval (back-to-back)" : 'it is arranged at once',
      deadlineToChoose: details.deadline,
      notChosenYet:
        'A card under your answer shows this choice with a "Confirm this way" button. Nothing is chosen until the student presses it and confirms. Tell them so in one sentence, mention any warning, and never say it was chosen.',
    };
  }
  if (action.kind === 'examClashWithdraw') {
    return {
      prepared: `withdrawing the back-to-back request for the ${clashWhat(details)}`,
      request: details.summary,
      notWithdrawnYet:
        'A card under your answer has a "Withdraw request" button. Nothing changes until the student presses it and confirms. Tell them so in one sentence, and never say it was withdrawn.',
    };
  }
  if (action.kind === 'calendarEvent') {
    return {
      prepared: 'Google Calendar event (one-time)',
      title: details.title,
      when: describeEventTime(details),
      ...(details.location ? { where: details.location } : {}),
      calendar: details.calendarName,
      notAddedYet:
        'A card under your answer shows this event with an "Add to Google Calendar" button. Nothing is added until the student presses it and confirms. Tell them so in one sentence, and never say it was added.',
    };
  }
  return {
    prepared: 'message to the advisor',
    to: details.to,
    characters: String(details.body ?? '').length,
    notSentYet:
      'A card under your answer shows the draft. The student can edit it there and press "Send", or ask you to change it. Nothing is sent until they press Send and confirm. Don\'t repeat the whole draft in your answer, and never say it was sent.',
  };
}

// What became of a proposal, for the model's history (cardNote)
const NOTE_STATUS = {
  roomBooking: {
    proposed: 'not booked yet: only the student can confirm it with the card\'s button',
    running: 'being booked',
    done: 'the student confirmed it on the card, and it is booked',
    failed: 'the student confirmed it, but it could not be booked',
    dismissed: 'the student discarded it: not booked',
    replaced: 'replaced by a newer proposal: not booked',
    expired: 'expired: not booked',
  },
  advisorMessage: {
    proposed: 'not sent yet: the student can edit it on the card and send it',
    running: 'being sent',
    done: 'the student sent it from the card (this is the text sent)',
    failed: 'the student pressed Send, but it could not be sent',
    dismissed: 'the student discarded it: not sent',
    replaced: 'replaced by a newer draft: not sent',
    expired: 'expired: not sent',
  },
  calendarEvent: {
    proposed: 'not added yet: only the student can add it with the card\'s button',
    running: 'being added',
    done: 'the student confirmed it on the card, and it is in their Google Calendar',
    failed: 'the student confirmed it, but it could not be added',
    dismissed: 'the student discarded it: not added',
    replaced: 'replaced by a newer proposal: not added',
    expired: 'expired: not added',
  },
  examEvents: {
    proposed: 'not added yet: only the student can add them with the card\'s button',
    running: 'being added',
    done: 'the student confirmed it on the card, and the exams are in their Google Calendar',
    failed: 'the student confirmed it, but they could not be added',
    dismissed: 'the student discarded it: not added',
    replaced: 'replaced by a newer proposal: not added',
    expired: 'expired: not added',
  },
  examClashChoice: {
    proposed: 'not chosen yet: only the student can confirm it with the card\'s button',
    running: 'being saved',
    done: 'the student confirmed it on the card, and it is their choice now',
    failed: 'the student confirmed it, but it could not be saved',
    dismissed: 'the student discarded it: not chosen',
    replaced: 'replaced by a newer proposal: not chosen',
    expired: 'expired: not chosen',
  },
  examClashWithdraw: {
    proposed: 'not withdrawn yet: only the student can confirm it with the card\'s button',
    running: 'being withdrawn',
    done: 'the student confirmed it on the card, and the request is withdrawn',
    failed: 'the student confirmed it, but it could not be withdrawn',
    dismissed: 'the student discarded it: still waiting for approval',
    replaced: 'replaced by a newer proposal: not withdrawn',
    expired: 'expired: not withdrawn',
  },
};

// A note about a card for the model's history (trimHistory): a proposal, what it held and what
// became of it (the service gives the history the cards' live state), so "make it shorter", "another
// room then" and "did it go through?" are answered right
export function cardNote(card) {
  if (card?.type !== 'action') return null;
  const details = card.details ?? {};
  const status = NOTE_STATUS[card.variant]?.[card.status ?? 'proposed'] ?? card.status;
  const why = card.status === 'failed' && card.error ? ` (${card.error})` : '';
  if (card.variant === 'roomBooking') {
    return `[A card under this answer proposed booking room ${details.room} on ${describeSlot(details)} for ${groupText(details.classmates)}; ${status}${why}.]`;
  }
  if (card.variant === 'advisorMessage') {
    return `[A card under this answer showed a draft message to ${details.to}; ${status}${why}:\n${details.body}]`;
  }
  if (card.variant === 'calendarEvent') {
    return `[A card under this answer proposed adding "${details.title}" on ${describeEventTime(details)} to the student's Google Calendar; ${status}${why}.]`;
  }
  if (card.variant === 'examEvents') {
    const titles = (details.events ?? []).map((event) => event.title).join(', ');
    return `[A card under this answer proposed adding ${plural(details.count ?? 0, 'exam')} (${titles}) to the student's Google Calendar; ${status}${why}.]`;
  }
  if (card.variant === 'examClashChoice') {
    return `[A card under this answer proposed sitting the ${clashWhat(details)} this way: ${details.summary}; ${status}${why}.]`;
  }
  if (card.variant === 'examClashWithdraw') {
    return `[A card under this answer proposed withdrawing the back-to-back request for the ${clashWhat(details)}; ${status}${why}.]`;
  }
  return null;
}

// Cards that already are a chart (the semester planner's weekly bars): an answer shown with one keeps
// no chart of its own, so the same weeks are never drawn twice (the card has more: official and
// personal parts, the level lines, each week's items)
const CHART_CARDS = new Set(['semesterLoad']);
export function withoutDuplicateCharts(reply = '', cards = []) {
  if (!cards.some((card) => CHART_CARDS.has(card?.type))) return reply;
  return reply.replace(/```chart[\s\S]*?```/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

// The cards one answer shows (tools/index.js withCards): the last of each kind, at most MAX_CARDS,
// in the order they were made. A card is { type, variant, ... }.
export const MAX_CARDS = 3;
export function dedupeCards(cards = []) {
  const last = new Map();
  cards.forEach((card, index) => last.set(`${card.type}:${card.variant ?? ''}`, index));
  return [...last.values()]
    .sort((a, b) => a - b)
    .slice(-MAX_CARDS)
    .map((index) => cards[index]);
}

// ---------- Agent messages ----------

// A LangChain message's type in 1.x ("ai", "human", "tool"…), with the older accessors as fallback
export const messageType = (message) => message?.type ?? message?.getType?.() ?? message?._getType?.();

// A message's content is a string, or a list of blocks of which only the text ones are read
export function messageText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => (typeof block === 'string' ? block : block?.type === 'text' ? block.text : ''))
    .join('');
}

// ---------- Guardrails (agent/guardrails.js) ----------
// The assistant answers only about Advisely: the website, the student's schedule, courses, record,
// requests, payments, advisor and graduation. Coding, math problems, what a course teaches, study
// help, other GUC matters and anything else are refused before the model runs.

// Words of the website and of the student's own studies. A question with one of them is never
// refused by the rules alone (GPA math on their own record is allowed; "I didn't get the OTP code" is
// about the site): the topic check reads it whole. Wide on purpose: a word here only costs that check
const STUDY_WORDS = new RegExp(
  [
    String.raw`\b(?:c?gpa|grades?|credits?|hours?|courses?|semesters?|terms?|probation|standing|graduat\w*|transcript|advis\w*|schedul\w*|timetable|allowance)\b`,
    String.raw`\b(?:otp|password|log ?in|sign ?in|account|profile|page|button|tab|menu|payments?|pay|wallet|bills?|receipts?|requests?|swaps?|preferences?|slots?|notifications?|deadlines?|registration|register|prerequisites?|electives?|bachelor|exit exams?|advisely|website|site|app)\b`,
    String.raw`\b(?:egp|sa3at|gadwal|madda|mawad|esbo3)\b`,
    // Study rooms and the advisor chat (the assistant books rooms and drafts messages)
    String.raw`\b(?:rooms?|bookings?|messages?|2a3a|o2da|ooda|resala|risala)\b`,
    'معدل|ساعات|ساعة|مادة|مواد|ترم|جدول|تخرج|مرشد|دفع|محفظة|طلب|باسورد|كلمة المرور|الموقع|درجات|قاعة|قاعه|اوضة|أوضة|غرفة|حجز|احجز|رسالة|رساله',
  ].join('|'),
  'i'
);

// Text that is code: refused even next to study words ("SELECT" in capitals only, since "select a
// course from the list" is English)
const CODE_SHAPE = [
  /```/,
  /\bdef\s+\w+\s*\(/,
  /\bfunction\s+\w*\s*\([^)]*\)\s*\{/,
  /#include\s*</,
  /\bpublic\s+(?:static\s+)?(?:void|class|int|String)\b/,
  /\bconsole\.log\s*\(/,
  /\bSystem\.out\.print/,
  /\bprintf\s*\(/,
  /\bSELECT\b[\s\S]{1,200}\bFROM\b/,
  /\b(?:for|while)\s*\([^)]*;[^)]*\)/,
  /=>\s*\{/,
];

const LANGUAGES = String.raw`python|java|javascript|typescript|c\+\+|c#|kotlin|swift|php|ruby|rust|golang|html|css|sql|react|node(?:\.?js)?|matlab|assembly`;
const LANGUAGE = String.raw`(?<![\w+#])(?:${LANGUAGES})(?![\w+#])`;

// Asking for code: write/fix/debug + code, a function, a program…; a language next to a verb or
// "code"; the Franco and Arabic forms ("ekteb code", "اكتب كود")
const CODE_INTENT = [
  new RegExp(
    String.raw`\b(?:write|fix|debug|implement|generate|refactor|optimi[sz]e|code|program|compile)\b[^.?!\n]{0,40}\b(?:code|function|program|script|algorithm|loop|recursion|query|regex|snippet|bug)\b`,
    'i'
  ),
  new RegExp(
    String.raw`\b(?:write|fix|debug|implement|learn|explain|code|program|error|bug|in)\s+(?:\w+\s+){0,3}${LANGUAGE}|${LANGUAGE}\s+(?:code|program|function|script|error|bug|syntax|loop|class)\b`,
    'i'
  ),
  /\b(?:ekteb|ektebly|e3mel|e3mly|a3mel|a3ml|sala7|salla7)\b[^.?!\n]{0,30}\b(?:code|function|program|bernameg|script)\b/i,
  /(?:اكتب|اكتبلي|اعمل|اعملي|صلح|صلحلي)\s*(?:لي\s*)?(?:كود|برنامج|دالة|فانكشن)|كود\s*(?:بايثون|جافا|سي)/,
];

// An expression with an operator between numbers or one-letter variables ("2x + 5 = 17", "x^2").
// A minus counts only with spaces around it, so dates (2026-12-09) and course codes never match
const MATH_EXPRESSION = String.raw`(?:\d|\b[a-z]\b|\))\s*(?:[+*/^×÷=]|\s-\s)\s*(?:\d|\b[a-z]\b|\()`;

// A math problem: solve/calculate/what is + an expression; calculus and algebra words; a bare sum
// ("12*7", "2+2=?", without / or - so dates never match); the Franco and Arabic forms
const MATH_INTENT = [
  new RegExp(String.raw`\b(?:solve|calculate|compute|evaluate|simplify|factori[sz]e|what is|what's|how much is)\b[^?!\n]{0,40}${MATH_EXPRESSION}`, 'i'),
  /\b(?:integral|integrate|derivative|differentiate|quadratic|polynomial|matrix|matrices|eigen\w*|logarithm|trigonometr\w*|calculus|algebra|pythagor\w*|theorem|prove that)\b/i,
  /^\s*\(?\d[\d.,]*\)?(?:\s*[+*×÷^]\s*\(?\d[\d.,]*\)?)+\s*(?:=\s*)?\??\s*$/,
  /\b(?:7el|7ell|e7seb|e7sebly)\b[^.?!\n]{0,30}\b(?:mas2ala|mas2ela|equation|mo3adla)\b/i,
  /(?:حل|احسب|اوجد|أوجد)\s*(?:لي\s*)?(?:المعادلة|المعادله|المسألة|المسالة|التكامل|التفاضل|المشتقة)|معادلة|تكامل|تفاضل|مشتقة/,
];

// Arabic-Indic and Persian digits as 0-9, so "٢س + ٥ = ١٧" reads like "2س + 5 = 17"
const westernDigits = (text) =>
  String(text).replace(/[٠-٩۰-۹]/g, (digit) => String((digit.charCodeAt(0) - 0x0660) % 0x90));

// 'code' or 'math' when a question is clearly one (no model needed to refuse it), else null: the
// topic check decides. Refuses only what is certain: a false refusal is worse than one more check
export function obviousOffTopic(question = '') {
  const text = westernDigits(question);
  if (CODE_SHAPE.some((pattern) => pattern.test(text))) return 'code';
  if (STUDY_WORDS.test(text)) return null;
  if (CODE_INTENT.some((pattern) => pattern.test(text))) return 'code';
  if (MATH_INTENT.some((pattern) => pattern.test(text))) return 'math';
  return null;
}

// The topic check's one-word answer: 'allow', 'block', or null when it said neither (or both)
export function parseGuardVerdict(text = '') {
  const words = String(text).toUpperCase().match(/\b(?:ALLOW|BLOCK)\b/g) ?? [];
  return new Set(words).size === 1 ? words[0].toLowerCase() : null;
}

// What a refused question gets, in Arabic when it is written in Arabic letters, else in English.
// It lists only what the student's type can use, and never sends a normal student to an advisor
export const TOPIC_REFUSALS = {
  advising: {
    en: "Sorry, I can only help with Advisely and your studies: your schedule, courses, grades, requests, payments, deadlines, graduation, study rooms and messages to your advisor. I can't help with coding, math problems or other topics.",
    ar: 'عذرًا، أستطيع المساعدة هنا فقط في Advisely ودراستك: جدولك وموادك ودرجاتك وطلباتك ومدفوعاتك والمواعيد والتخرج وحجز قاعات المذاكرة ورسائل مرشدك. لا أستطيع المساعدة في البرمجة أو مسائل الرياضيات أو مواضيع أخرى.',
  },
  normal: {
    en: "Sorry, I can only help with Advisely and your studies: your schedule, courses, group swaps, deadlines, notifications and study rooms. I can't help with coding, math problems or other topics.",
    ar: 'عذرًا، أستطيع المساعدة هنا فقط في Advisely ودراستك: جدولك وموادك وتبديل المجموعات والمواعيد والإشعارات وحجز قاعات المذاكرة. لا أستطيع المساعدة في البرمجة أو مسائل الرياضيات أو مواضيع أخرى.',
  },
};

export function topicRefusal(question = '', studentType = 'normal') {
  const texts = TOPIC_REFUSALS[studentType] ?? TOPIC_REFUSALS.normal;
  return /[؀-ۿ]/.test(question) ? texts.ar : texts.en;
}

// A line of code in an answer (the assistant writes Markdown, never code, so these never appear in a
// real one)
const CODE_LINE =
  /^\s*(?:def \w+\(|class \w+\s*[(:{]|import \w|from \w+ import|#include|public |private |function \w*\(|(?:const|let|var) \w+ =|for\s*\(|while\s*\(|if\s*\(.*\)\s*\{|return\b.*;|print\(|console\.log|System\.out|SELECT |INSERT INTO|\}\s*$)/;

// The only fenced blocks an answer may have: a chart (JSON drawn by the widget) and a Mermaid
// diagram. Any other fence is code.
export const DRAWING_LANGUAGES = ['chart', 'mermaid'];
const DRAWING_BLOCK = /^```(chart|mermaid)[ \t]*\n([\s\S]*?)\n```[ \t]*$/gm;
// Mermaid lines that run scripts or open links; the widget renders with securityLevel 'strict'
// anyway, and clickable nodes use "%% ask Node: question" instead
const MERMAID_ACTION = /^\s*(?:click|callback|href)\b|javascript:/im;

// The chart and Mermaid blocks of an answer: [{ language, body }]
export function drawingBlocks(text = '') {
  return [...String(text).matchAll(DRAWING_BLOCK)].map(([, language, body]) => ({ language, body }));
}

// True when an answer contains code: a code block (other than a chart or a safe Mermaid diagram), or
// at least two lines that are code
export function looksLikeCode(text = '') {
  const value = String(text);
  if (drawingBlocks(value).some(({ language, body }) => language === 'mermaid' && MERMAID_ACTION.test(body))) return true;
  const rest = value.replace(DRAWING_BLOCK, '');
  if (rest.includes('```')) return true;
  return rest.split('\n').filter((line) => CODE_LINE.test(line)).length >= 2;
}

// The email addresses an answer may show: only the student's own assigned advisor's (studentFacts
// gives it to the model so the student can contact them); every other one is hidden
export function guardAllowedEmails(profile) {
  const email = profile?.assignedAdvisor?.gucEmail;
  return email ? [String(email).toLowerCase()] : [];
}

// ---------- Tool results ----------

// Ids mean nothing to the assistant and only cost tokens; secrets must never reach it; email
// addresses aren't needed (the advisor's comes from studentFacts) and stay out of the model's input:
// any key with "email" in it (email, gucEmail, advisorEmail…). An address inside a text is hidden by
// the email guard (agent/guardrails.js)
const HIDDEN_KEYS = /^(_id|__v|id|password|passwordHash|codeHash|token|refreshToken|accessToken)$/i;
const EMAIL_KEY = /email/i;
const ID_SUFFIX = /Ids?$/; // termId, slotIds… (case-sensitive: "paid" is not an id)
const OBJECT_ID = /^[a-f0-9]{24}$/;

const isHiddenKey = (key) => HIDDEN_KEYS.test(key) || EMAIL_KEY.test(key) || ID_SUFFIX.test(key);

// A service result as small plain data: documents become JSON, ids and secrets are dropped, long
// lists and texts are cut (the cut is said, so the assistant doesn't think it has everything)
export function compactResult(value, { maxItems = 25, maxString = 600, maxDepth = 7 } = {}) {
  const plain = value === undefined ? null : JSON.parse(JSON.stringify(value));
  const clean = (node, depth) => {
    if (Array.isArray(node)) {
      const items = node
        .slice(0, maxItems)
        .map((item) => clean(item, depth + 1))
        .filter((item) => item !== undefined);
      if (node.length > maxItems) items.push(`…and ${node.length - maxItems} more`);
      return items;
    }
    if (node && typeof node === 'object') {
      if (depth >= maxDepth) return '…';
      const out = {};
      for (const [key, child] of Object.entries(node)) {
        if (isHiddenKey(key)) continue;
        const cleaned = clean(child, depth + 1);
        if (cleaned !== undefined) out[key] = cleaned;
      }
      return out;
    }
    if (typeof node === 'string') {
      if (OBJECT_ID.test(node)) return undefined;
      return node.length > maxString ? `${node.slice(0, maxString)}…` : node;
    }
    return node;
  };
  return clean(plain, 0);
}

// What a tool hands back to the model: JSON text, at most about 12,000 characters. maxItems is per
// tool: a list of remaining courses must not be cut at 25.
const MAX_TOOL_RESULT_CHARS = 12000;
export function toolResultText(value, { maxItems = 25 } = {}) {
  let text = JSON.stringify(compactResult(value, { maxItems }));
  if (text.length > MAX_TOOL_RESULT_CHARS) text = JSON.stringify(compactResult(value, { maxItems: 8, maxString: 200 }));
  if (text.length > MAX_TOOL_RESULT_CHARS) text = `${text.slice(0, MAX_TOOL_RESULT_CHARS)}… (shortened)`;
  return text;
}

// The payments and wallet modules keep money as whole piasters (1 EGP = 100 piasters). Before the
// assistant sees it, each such field becomes "<field>EGP" in pounds (the "formatted…" copies are
// dropped, they only repeat it). Only for those two modules: extra-hours costs are already pounds.
const PIASTER_KEYS = new Set(['totalAmount', 'pricePerHour', 'subtotal', 'amount', 'balance', 'balanceAfter']);
export function inEGP(value) {
  const convert = (node) => {
    if (Array.isArray(node)) return node.map(convert);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('formatted')) continue;
      if (PIASTER_KEYS.has(key) && typeof child === 'number') out[`${key}EGP`] = child / 100;
      else out[key] = convert(child);
    }
    return out;
  };
  return convert(value === undefined ? null : JSON.parse(JSON.stringify(value)));
}

// ---------- The knowledge base (knowledge/kb/*.md) ----------

const META_LINE = /^(audience|pages|questions):\s*(.*)$/i;
const splitList = (value, separator) =>
  value
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);

// One entry per "## " heading. Right under the heading come the metadata lines, then the body:
//   ## Paying for approved extra hours
//   audience: advising
//   pages: payment-requests, wallet
//   questions: how do I pay; pay now or later; ezay adfa3
//   The text of the answer…
// Anything before the first heading (the file's title and notes) is not an entry.
export function parseKb(markdown = '', source = '') {
  const sections = String(markdown).replace(/\r\n/g, '\n').split(/^## /m).slice(1);
  return sections.map((section) => {
    const [titleLine, ...lines] = section.split('\n');
    const entry = { title: titleLine.trim(), audience: '', pages: [], questions: [], body: '', source };
    let index = 0;
    for (; index < lines.length; index += 1) {
      const line = lines[index].trim();
      if (!line) continue;
      const meta = line.match(META_LINE);
      if (!meta) break;
      const [, key, value] = meta;
      if (key.toLowerCase() === 'audience') entry.audience = value.trim().toLowerCase();
      else if (key.toLowerCase() === 'pages') entry.pages = splitList(value, ',');
      else entry.questions = splitList(value, ';');
    }
    entry.body = lines.slice(index).join('\n').trim();
    return entry;
  });
}

const PAGE_PLACEHOLDER = /\{\{page:([a-z0-9-]+)\}\}/g;
const VALUE_PLACEHOLDER = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
const ANY_PLACEHOLDER = /\{\{[^}]*\}\}/;

// Fills {{page:id}} with a link to that page and {{NAME}} with a value from the code, so the
// knowledge base never repeats a path or a number that could go stale. Throws on an unknown one.
export function resolvePlaceholders(text, { pages = [], constants = {} } = {}) {
  const resolved = String(text)
    .replace(PAGE_PLACEHOLDER, (whole, id) => {
      const page = pages.find((candidate) => candidate.id === id);
      if (!page) throw new Error(`Unknown page in the knowledge base: ${whole}`);
      if (page.path.includes(':')) throw new Error(`${whole} needs an id in its path, so it cannot be linked`);
      return `[${page.label}](${page.path})`;
    })
    .replace(VALUE_PLACEHOLDER, (whole, name) => {
      if (!(name in constants)) throw new Error(`Unknown value in the knowledge base: ${whole}`);
      return String(constants[name]);
    });
  const leftover = resolved.match(ANY_PLACEHOLDER);
  if (leftover) throw new Error(`Unresolved placeholder in the knowledge base: ${leftover[0]}`);
  return resolved;
}

export const countWords = (text = '') => String(text).split(/\s+/).filter(Boolean).length;

// The text embedded for an entry: title and questions first, so they always fit the model's input
export const kbEntryText = (entry) => `${entry.title}\nQuestions: ${entry.questions.join('; ')}\n${entry.body}`;

// An entry's id in the index (and in the retrieval benchmark's labels): its file and its title,
// "advising.md" + "Your credit-hour allowance" -> "advising:your-credit-hour-allowance"
export function kbEntryId({ source = '', title = '' }) {
  const slug = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${String(source).replace(/\.md$/, '')}:${slug}`;
}

// Why an entry can't go into the index; [] when it is fine. Used by the indexer and the tests.
export function kbEntryProblems(entry, { pages = [], constants = {} } = {}) {
  const problems = [];
  if (!entry.title) problems.push('it has no title');
  if (!AUDIENCES.includes(entry.audience)) problems.push(`audience must be one of ${AUDIENCES.join(', ')}`);
  if (!entry.questions.length) problems.push('it has no questions line');
  if (!entry.body) problems.push('it has no text');
  for (const id of entry.pages) {
    if (!pages.some((page) => page.id === id)) problems.push(`unknown page "${id}" in its pages line`);
  }
  if (/APP_URL/.test(entry.body)) problems.push('it still uses {{APP_URL}}; use {{page:id}}');
  try {
    resolvePlaceholders(entry.body, { pages, constants });
  } catch (err) {
    problems.push(err.message);
  }
  const words = countWords(kbEntryText(entry));
  if (words > MAX_KB_ENTRY_WORDS) problems.push(`it has ${words} words (at most ${MAX_KB_ENTRY_WORDS})`);
  return problems;
}
