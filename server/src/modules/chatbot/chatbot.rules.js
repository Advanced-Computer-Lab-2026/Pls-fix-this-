// Rules: pure chatbot logic. Plain input in, answer out: no database, no HTTP, no LangChain.
// Which tools and pages each student type gets, the links an answer may carry, the knowledge-base
// format, the facts about the student the assistant is told, and how tool results are trimmed.
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import { DEADLINE_FIELDS, getTermPhase, isBeforeDeadline } from '../academicTerms/academicTerms.rules.js';
import { calcAllowance } from '../advising/advising.rules.js';
import { BLOCKING_STEP } from '../student_list/constants/workflowStatus.js';

export const STUDENT_TYPES = ['normal', 'advising'];
// Who a page, a tool or a knowledge-base entry is for
export const AUDIENCES = [...STUDENT_TYPES, 'both'];

export const MAX_MESSAGE_LENGTH = 1000;
export const MAX_PAGE_PATH_LENGTH = 200;
// Earlier messages sent to the model with each question (the rest stay stored, not sent)
export const HISTORY_FOR_MODEL = 10;
// Messages kept per conversation; older ones are dropped
export const MAX_STORED_MESSAGES = 50;
// A conversation is deleted this many days after its last message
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
};

export const toolNamesFor = (studentType) =>
  Object.keys(TOOL_AUDIENCE).filter((name) => forAudience(TOOL_AUDIENCE[name], studentType));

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

// The last messages, only what the model needs
export const trimHistory = (messages = [], limit = HISTORY_FOR_MODEL) =>
  messages.slice(-limit).map(({ role, content }) => ({ role, content }));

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

// Takes the [label](/path) links out of an answer. Links to pages this student may open become
// buttons (links); every other link (an unknown page, another site) is dropped and only its label
// stays in the text, so the assistant can never send a student to a page that bounces them.
export function extractLinks(text = '', pages = []) {
  const matchers = pages.map((page) => pathPattern(page.path));
  const links = [];
  const reply = String(text).replace(MARKDOWN_LINK, (whole, label, target) => {
    const path = target.split(/[?#]/)[0];
    const allowed = path.startsWith('/') && matchers.some((pattern) => pattern.test(path));
    if (allowed && !links.some((link) => link.to === path)) links.push({ label: label.trim(), to: path });
    return label;
  });
  return { reply: reply.trim(), links };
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

// ---------- Tool results ----------

// Ids mean nothing to the assistant and only cost tokens; secrets must never reach it; email
// addresses aren't needed (the advisor's comes from studentFacts) and stay out of the model's input
const HIDDEN_KEYS = /^(_id|__v|id|password|passwordHash|codeHash|token|refreshToken|accessToken|email|gucEmail)$/i;
const ID_SUFFIX = /Ids?$/; // termId, slotIds… (case-sensitive: "paid" is not an id)
const OBJECT_ID = /^[a-f0-9]{24}$/;

const isHiddenKey = (key) => HIDDEN_KEYS.test(key) || ID_SUFFIX.test(key);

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
