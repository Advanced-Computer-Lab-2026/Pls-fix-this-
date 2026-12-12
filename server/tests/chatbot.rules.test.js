// Unit tests for the chatbot's pure rules (no database, no model, no LangChain): which tools and
// pages each student type gets, link checking, the knowledge-base format, the facts the assistant is
// told, how tool results are trimmed, and that the site map stays in step with the client's menu.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIENCES,
  CATALOGUE_DETAILS_UP_TO,
  CATALOGUE_LIST_UP_TO,
  TOOL_ACTIVITY,
  TOOL_AUDIENCE,
  catalogueAnswer,
  catalogueCourse,
  compactResult,
  describeTerm,
  extractLinks,
  withToolPages,
  inEGP,
  nextTermAfter,
  pageAt,
  pagesFor,
  parseKb,
  pickCurrentTerm,
  recommendedInSemester,
  resolvePlaceholders,
  studentFacts,
  teachingWeeks,
  toolActivity,
  toolNamesFor,
  toolResultText,
  trimHistory,
} from '../src/modules/chatbot/chatbot.rules.js';
import { SITE_PAGES, linkablePages } from '../src/modules/chatbot/knowledge/sitePages.js';
import { ALL_TOOLS, toolsFor, withProgress } from '../src/modules/chatbot/tools/index.js';
import { buildSystemPrompt } from '../src/modules/chatbot/agent/systemPrompt.js';
// The client's menu is plain JavaScript with no imports, so the server's tests can read it
import { menuFor } from '../../client/src/session/menu.js';
// Likewise the home page's date rules: the assistant's teaching week must match "Week N of M" there
import { teachingProgress } from '../../client/src/pages/home/homeRules.js';
// And the words the widget shows for each step the assistant streams
import { ACTIVITY_VIEWS, STEP_VIEWS } from '../../client/src/components/chatbot/chatSteps.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-07T10:00:00Z');
const at = (days) => new Date(NOW.getTime() + days * DAY).toISOString();

const ADVISING_PROFILE = {
  fullName: 'Sara Ahmed Hassan',
  gucEmail: 'sara.ahmed@student.guc.edu.eg',
  studentId: '58-1234',
  studentType: 'advising',
  major: 'CSEN',
  currentSemester: 5,
  academicStanding: 'probation',
  scheduleStatus: 'Awaiting Payment Choice',
  assignedAdvisor: { fullName: 'Hoda Samir', gucEmail: 'hoda.samir@guc.edu.eg' },
};
const NORMAL_PROFILE = {
  fullName: 'Laila Mostafa',
  studentId: '61-1004',
  studentType: 'normal',
  major: 'DMET',
  currentSemester: 3,
  academicStanding: 'good_standing',
  scheduleStatus: 'Schedule Assigned',
  assignedAdvisor: null,
};

describe('tools per student type', () => {
  it('gives a normal student the swap tool and the study rooms, and none of the advising-only tools', () => {
    assert.deepEqual(toolNamesFor('normal').sort(), [
      'find_free_rooms',
      'get_course_catalogue',
      'get_course_details',
      'get_my_courses',
      'get_my_exam_timetable',
      'get_my_google_calendar',
      'get_my_room_bookings',
      'get_my_timetable',
      'get_notifications',
      'get_semester_load',
      'get_swap_options',
      'get_terms',
      'propose_calendar_event',
      'propose_exams_to_calendar',
      'propose_room_booking',
    ]);
  });

  it('gives an advising student every tool except the swap tool', () => {
    const names = toolNamesFor('advising');
    assert.ok(!names.includes('get_swap_options'));
    for (const name of ['get_payment_requests', 'get_wallet', 'get_academic_history', 'get_transcript', 'get_terms', 'propose_room_booking', 'draft_advisor_message', 'get_my_google_calendar', 'propose_calendar_event', 'get_semester_load', 'get_my_exam_timetable', 'propose_exams_to_calendar', 'get_my_exam_clashes', 'get_exam_clash_options', 'propose_exam_clash_choice', 'propose_exam_clash_withdraw']) {
      assert.ok(names.includes(name), name);
    }
  });

  it('lets only advising students draft a message to an advisor (normal students have none)', () => {
    assert.ok(!toolNamesFor('normal').includes('draft_advisor_message'));
  });

  it('has exactly one definition for every tool in TOOL_AUDIENCE', () => {
    assert.deepEqual(ALL_TOOLS.map((tool) => tool.name).sort(), Object.keys(TOOL_AUDIENCE).sort());
    assert.deepEqual(toolsFor('normal').map((tool) => tool.name).sort(), toolNamesFor('normal').sort());
  });

  it('never lets the model choose a student: no tool input names a student or an id', () => {
    for (const tool of ALL_TOOLS) {
      assert.equal(tool.schema.type, 'object', tool.name);
      assert.equal(tool.schema.additionalProperties, false, `${tool.name} must refuse extra input`);
      for (const property of Object.keys(tool.schema.properties)) {
        if (`${tool.name}.${property}` === 'propose_room_booking.classmateIds') continue; // the next test
        assert.doesNotMatch(property, /student|user|ids?$/i, `${tool.name}.${property}`);
      }
    }
  });

  // The one input that names other people: the classmates of a room booking, by their student IDs,
  // exactly as the Book a room page takes them. It never chooses whose data is read or who books
  it('takes other students only as the classmates of a proposed room booking', () => {
    const withPeople = ALL_TOOLS.flatMap((tool) =>
      Object.keys(tool.schema.properties).filter((property) => /ids?$/i.test(property)).map((property) => `${tool.name}.${property}`)
    );
    assert.deepEqual(withPeople, ['propose_room_booking.classmateIds']);
  });
});

describe("the assistant's steps, as the widget shows them", () => {
  it('gives every tool an activity the widget has words for, and a fallback for a new tool', () => {
    assert.deepEqual(Object.keys(TOOL_ACTIVITY).sort(), Object.keys(TOOL_AUDIENCE).sort());
    for (const [tool, activity] of Object.entries(TOOL_ACTIVITY)) {
      assert.ok(ACTIVITY_VIEWS[activity], `${tool}: no words for "${activity}" in client chatSteps.js`);
    }
    assert.equal(toolActivity('get_something_new'), 'information');
    assert.ok(ACTIVITY_VIEWS.information);
    assert.ok(STEP_VIEWS.searching && STEP_VIEWS.thinking);
  });

  it('never shows "Thinking" while a tool runs: each tool has an animation of its own', () => {
    for (const [activity, view] of Object.entries(ACTIVITY_VIEWS)) {
      assert.notEqual(view.orb, STEP_VIEWS.thinking.orb, activity);
      assert.doesNotMatch(view.label, /thinking/i, activity);
    }
  });

  it('reports a tool when it starts, and thinking once no tool is running, even when one fails', async () => {
    const steps = [];
    const release = {};
    const definitions = [
      { name: 'get_my_timetable', run: () => new Promise((resolve) => (release.timetable = resolve)) },
      { name: 'get_wallet', run: () => new Promise((_, reject) => (release.wallet = reject)) },
    ];
    const [timetable, wallet] = withProgress(definitions, (step) => steps.push(step));
    assert.equal(timetable.name, 'get_my_timetable');

    // The model asked for both at once
    const both = [timetable.run({}, {}), wallet.run({}, {}).catch((err) => err.message)];
    assert.deepEqual(steps, [
      { step: 'tool', activity: 'schedule' },
      { step: 'tool', activity: 'payments' },
    ]);
    release.wallet(new Error('down'));
    await both[1];
    assert.equal(steps.length, 2, 'the timetable is still running');
    release.timetable('rows');
    assert.deepEqual(await Promise.all(both), ['rows', 'down']);
    assert.deepEqual(steps.at(-1), { step: 'thinking' });
    assert.equal(steps.length, 3);
  });
});

describe('pages per student type and the client menu', () => {
  const flatten = (items) => items.flatMap((item) => (item.children ? flatten(item.children) : [item]));

  for (const studentType of ['normal', 'advising']) {
    it(`has every ${studentType} student menu page, with an audience that includes them`, () => {
      const allowed = pagesFor(SITE_PAGES, studentType).map((page) => page.path);
      for (const item of flatten(menuFor('student', studentType))) {
        assert.ok(allowed.includes(item.to), `${item.label} (${item.to}) is missing from sitePages.js for ${studentType} students`);
      }
    });
  }

  it('gives every page a known audience and a unique id', () => {
    const ids = SITE_PAGES.map((page) => page.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const page of SITE_PAGES) assert.ok(AUDIENCES.includes(page.audience), page.id);
  });

  it('keeps advising-only pages away from normal students and the swap page away from advising students', () => {
    const normal = pagesFor(SITE_PAGES, 'normal').map((page) => page.id);
    const advising = pagesFor(SITE_PAGES, 'advising').map((page) => page.id);
    assert.ok(!normal.includes('payment-requests') && !normal.includes('wallet') && !normal.includes('transcript'));
    assert.ok(normal.includes('swap-groups') && !advising.includes('swap-groups'));
  });

  it('finds the page a path belongs to, including pages with a parameter', () => {
    assert.equal(pageAt(SITE_PAGES, '/payment-requests?tab=x').id, 'payment-requests');
    assert.equal(pageAt(SITE_PAGES, '/schedule/courses/CSEN%20701').id, 'course-details');
    assert.equal(pageAt(SITE_PAGES, '/students'), null);
  });
});

describe('links in answers', () => {
  const advisingLinks = linkablePages(pagesFor(SITE_PAGES, 'advising'));

  it('keeps links to pages the student may open as buttons and leaves their labels in the text', () => {
    const { reply, links } = extractLinks('Open [Payment requests](/payment-requests) and press Pay now.', advisingLinks);
    assert.equal(reply, 'Open Payment requests and press Pay now.');
    assert.deepEqual(links, [{ label: 'Payment requests', to: '/payment-requests' }]);
  });

  it("drops links to staff pages, other sites, pages needing an id, and the other type's pages", () => {
    const text =
      '[Students](/students) [Google](https://google.com) [Bill](/financial-records/abc) [Swap](/schedule/swap-groups)';
    const { reply, links } = extractLinks(text, advisingLinks);
    assert.deepEqual(links, []);
    assert.equal(reply, 'Students Google Bill Swap');
  });

  it("ends a Live plan answer with a link to its page, once, and never for a student who can't open it", () => {
    const living = { label: 'Live plan', to: '/my-graduation-plan/living-plan' };
    const written = [{ label: 'Payment requests', to: '/payment-requests' }];
    assert.deepEqual(withToolPages(written, ['get_living_plan', 'preview_living_plan_path'], advisingLinks), [...written, living]);
    assert.deepEqual(withToolPages([living], ['get_living_plan'], advisingLinks), [living]);
    assert.deepEqual(withToolPages([], ['get_schedule'], advisingLinks), []);
    const normalLinks = linkablePages(pagesFor(SITE_PAGES, 'normal'));
    assert.deepEqual(withToolPages([], ['get_living_plan'], normalLinks), []);
  });

  it('links a course details page and lists each page once', () => {
    const { links } = extractLinks(
      '[CSEN 701](/schedule/courses/CSEN%20701) [My courses](/schedule/courses) [again](/schedule/courses)',
      advisingLinks
    );
    assert.deepEqual(links, [
      { label: 'CSEN 701', to: '/schedule/courses/CSEN%20701' },
      { label: 'My courses', to: '/schedule/courses' },
    ]);
  });
});

describe('terms', () => {
  const winter = { _id: 'w', name: 'Winter 2026/2027', startDate: at(-60), endDate: at(60), advisingDeadline: at(5), swapDeadline: at(-1) };
  const spring = { _id: 's', name: 'Spring 2026/2027', startDate: at(70), endDate: at(190) };
  const summer = { _id: 'u', name: 'Summer 2027', startDate: at(200), endDate: at(250) };

  it('picks the running term, else the next one to start, else none', () => {
    assert.equal(pickCurrentTerm([spring, winter], NOW).name, 'Winter 2026/2027');
    assert.equal(pickCurrentTerm([summer, spring], NOW).name, 'Spring 2026/2027');
    assert.equal(pickCurrentTerm([], NOW), null);
    assert.equal(nextTermAfter([winter, summer, spring], winter).name, 'Spring 2026/2027');
  });

  it('says which deadlines are still open, and null for a date the term lacks', () => {
    const described = describeTerm({ ...winter, registrationStartDate: at(-70), registrationEndDate: at(-65) }, NOW);
    assert.deepEqual(described.stillOpen, { registration: false, advising: true, swap: false });
    assert.equal(describeTerm(spring, NOW).stillOpen.advising, null);
    assert.match(described.dates.advisingDeadline, /^\d{4}-\d{2}-\d{2}$/);
  });

  // The seeded Winter 2026/2027 (seed/terms.seed.js): teaching Saturday 19 Sep 2026 to Saturday 2 Jan 2027
  const seededWinter = { ...winter, teachingStartDate: '2026-09-19', teachingEndDate: '2027-01-02' };

  it('gives the teaching week the home page shows: week 12 of 15 on 8 Dec 2026, not 16 weeks', () => {
    assert.deepEqual(teachingWeeks(seededWinter, new Date('2026-12-08T10:00:00Z')), { status: 'teaching', week: 12, totalWeeks: 15 });
    assert.deepEqual(teachingWeeks(seededWinter, new Date('2026-09-10T10:00:00Z')), { status: 'not started', totalWeeks: 15 });
    assert.deepEqual(teachingWeeks(seededWinter, new Date('2027-01-10T10:00:00Z')), { status: 'finished', totalWeeks: 15 });
    assert.deepEqual(describeTerm(seededWinter, new Date('2026-12-08T10:00:00Z')).teaching, { status: 'teaching', week: 12, totalWeeks: 15 });
    assert.equal(teachingWeeks(winter, NOW), null);
    assert.equal(describeTerm(winter, NOW).teaching, null);
  });

  it("agrees with the home page's teachingProgress on every day around teaching", () => {
    const STATUS = { before: 'not started', teaching: 'teaching', after: 'finished' };
    const terms = [
      seededWinter,
      { teachingStartDate: '2027-02-13', teachingEndDate: '2027-05-29' }, // the seeded Spring
      { teachingStartDate: '2027-07-04', teachingEndDate: '2027-07-29' }, // a summer term, not whole weeks
    ];
    for (const term of terms) {
      const first = new Date(term.teachingStartDate).getTime() - 10 * DAY;
      const last = new Date(term.teachingEndDate).getTime() + 10 * DAY;
      for (let t = first; t <= last; t += DAY / 2) {
        const now = new Date(t);
        const home = teachingProgress(term, now);
        const ours = teachingWeeks(term, now);
        assert.equal(ours.status, STATUS[home.state], now.toISOString());
        assert.equal(ours.totalWeeks, home.totalWeeks, now.toISOString());
        assert.equal(ours.week, home.week, now.toISOString());
      }
    }
  });
});

describe('the facts the assistant is told', () => {
  it("gives an advising student's status, what blocks it, the allowance on probation and the advisor", () => {
    const facts = studentFacts(ADVISING_PROFILE, NOW);
    assert.match(facts, /First name: Sara\n/);
    assert.match(facts, /Schedule status: Awaiting Payment Choice \(waiting for: Student must choose how to pay/);
    // Semester 5 is 30 hours; on probation 25% less, rounded up
    assert.match(facts, /Credit-hour allowance per term: 23 hours/);
    assert.match(facts, /Assigned advisor: Hoda Samir \(hoda\.samir@guc\.edu\.eg\)/);
  });

  it("leaves out the student's full name, email and student ID", () => {
    const facts = studentFacts(ADVISING_PROFILE, NOW);
    assert.doesNotMatch(facts, /Hassan|sara\.ahmed@|58-1234/);
  });

  it('gives a normal student no allowance or advisor lines', () => {
    const facts = studentFacts(NORMAL_PROFILE, NOW);
    assert.match(facts, /Student type: normal student/);
    assert.doesNotMatch(facts, /allowance|advisor/i);
  });

  it('builds a prompt with the GPA scale and only the pages of the student type', () => {
    const prompt = buildSystemPrompt({
      profile: NORMAL_PROFILE,
      pages: pagesFor(SITE_PAGES, 'normal'),
      pagePath: '/schedule/swap-groups',
      knowledge: [{ title: 'What a group swap is', text: 'A swap exchanges your whole group.' }],
      now: NOW,
    });
    assert.match(prompt, /a LOWER GPA is BETTER/);
    assert.match(prompt, /The student is on this page now: Swap groups/);
    assert.match(prompt, /### What a group swap is\nA swap exchanges/);
    assert.doesNotMatch(prompt, /\(\/payment-requests\)/);
  });

  it('never sends a normal student to an advisor, and sends an advising student to theirs', () => {
    const promptFor = (profile) => buildSystemPrompt({ profile, pages: pagesFor(SITE_PAGES, profile.studentType), now: NOW });
    const normal = promptFor(NORMAL_PROFILE);
    assert.match(normal, /suggest who can help: the faculty coordinator or administration/);
    assert.match(normal, /A normal student has no advisor/);
    assert.doesNotMatch(normal, /made by their advisor|suggest who can help: their advisor/);
    const advising = promptFor(ADVISING_PROFILE);
    assert.match(advising, /suggest who can help: their advisor/);
    assert.match(advising, /made by their advisor/);
  });
});

describe('the course catalogue', () => {
  // A course as courses.service listCourses returns it, prerequisites populated
  const course = (code, extra = {}) => ({
    _id: '0123456789abcdef01234567',
    code,
    name: `Course ${code}`,
    creditHours: 4,
    courseType: 'core',
    recommendedFor: [{ major: 'CSEN', semester: 5 }, { major: 'DMET', semester: 7 }],
    offeringSeasons: ['Winter'],
    prerequisites: [],
    ...extra,
  });

  it('describes a course with its type, majors and semesters, seasons and prerequisite codes', () => {
    const german = course('GERM 101', {
      courseType: 'huma',
      recommendedFor: [{ major: 'CSEN' }],
      offeringSeasons: ['Winter', 'Spring'],
      prerequisites: [{ _id: 'x', code: 'GERM 100', name: 'German 0' }],
    });
    assert.deepEqual(catalogueCourse(german), {
      code: 'GERM 101',
      name: 'Course GERM 101',
      creditHours: 4,
      type: 'humanities',
      recommendedFor: ['CSEN, any semester'],
      offeredIn: ['Winter', 'Spring'],
      prerequisites: ['GERM 100'],
    });
    assert.deepEqual(catalogueCourse(course('CSEN 501')).recommendedFor, ['CSEN semester 5', 'DMET semester 7']);
  });

  it("keeps a semester's courses, of one major when given", () => {
    const courses = [course('CSEN 501'), course('DMET 701', { recommendedFor: [{ major: 'DMET', semester: 5 }] }), course('GERM 101', { recommendedFor: [{ major: 'CSEN' }] })];
    assert.deepEqual(recommendedInSemester(courses, 5).map((c) => c.code), ['CSEN 501', 'DMET 701']);
    assert.deepEqual(recommendedInSemester(courses, 5, 'DMET').map((c) => c.code), ['DMET 701']);
    assert.deepEqual(recommendedInSemester(courses, 7, 'DMET').map((c) => c.code), ['CSEN 501']);
  });

  it('gives details for a few courses, one line each for many, and says when it cut the list', () => {
    const many = (count) => Array.from({ length: count }, (_, i) => course(`CSEN ${100 + i}`));
    assert.match(catalogueAnswer([]).note, /No course/);
    const few = catalogueAnswer(many(CATALOGUE_DETAILS_UP_TO));
    assert.equal(few.courses[0].creditHours, 4);
    assert.equal(few.note, undefined);
    const lines = catalogueAnswer(many(CATALOGUE_DETAILS_UP_TO + 1));
    assert.equal(lines.courses[0], 'CSEN 100 Course CSEN 100: core, 4 credit hours');
    assert.doesNotMatch(lines.note, /only the first/);
    const cut = catalogueAnswer(many(CATALOGUE_LIST_UP_TO + 5));
    assert.equal(cut.found, CATALOGUE_LIST_UP_TO + 5);
    assert.equal(cut.courses.length, CATALOGUE_LIST_UP_TO);
    assert.match(cut.note, new RegExp(`only the first ${CATALOGUE_LIST_UP_TO}`));
  });

  it('fits a full list of long course names in one tool result, uncut', () => {
    const longName = 'Advanced Topics in Media Engineering and Technology';
    const courses = Array.from({ length: CATALOGUE_LIST_UP_TO }, (_, i) => course(`DMET ${1000 + i}`, { name: longName, courseType: 'elective' }));
    const text = toolResultText(catalogueAnswer(courses), { maxItems: CATALOGUE_LIST_UP_TO });
    assert.ok(text.length < 12_000, `${text.length} characters`);
    assert.equal(JSON.parse(text).courses.length, CATALOGUE_LIST_UP_TO);
  });
});

describe('the conversation and tool results', () => {
  it('sends only the last messages, as role and content', () => {
    const messages = Array.from({ length: 14 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}`, links: [] }));
    const trimmed = trimHistory(messages, 10);
    assert.equal(trimmed.length, 10);
    assert.deepEqual(trimmed[0], { role: 'user', content: 'm4' });
  });

  it('drops ids, emails and secrets, and says when a list was cut', () => {
    const result = compactResult(
      {
        _id: '0123456789abcdef01234567',
        termId: 'x',
        status: 'paid',
        advisor: { fullName: 'Hoda', gucEmail: 'h@guc.edu.eg' },
        passwordHash: 'secret',
        courses: Array.from({ length: 30 }, (_, i) => ({ code: `C${i}`, courseId: 'y' })),
      },
      { maxItems: 3 }
    );
    assert.deepEqual(result, {
      status: 'paid',
      advisor: { fullName: 'Hoda' },
      courses: [{ code: 'C0' }, { code: 'C1' }, { code: 'C2' }, '…and 27 more'],
    });
  });

  it('keeps tool results small', () => {
    const huge = { rows: Array.from({ length: 500 }, () => ({ text: 'x'.repeat(500) })) };
    assert.ok(toolResultText(huge).length <= 12_100);
  });

  it('turns piasters into pounds and drops the formatted copies', () => {
    assert.deepEqual(inEGP({ balance: 150000, history: [{ amount: 80000, balanceAfter: 70000, formattedAmount: '800.00 EGP' }] }), {
      balanceEGP: 1500,
      history: [{ amountEGP: 800, balanceAfterEGP: 700 }],
    });
  });
});

describe('the knowledge-base format', () => {
  const markdown = [
    '# Title of the file',
    'Notes that are not an entry.',
    '',
    '## Paying',
    '',
    'audience: advising',
    'pages: payment-requests, wallet',
    'questions: how do I pay; ezay adfa3',
    'Open {{page:payment-requests}}. A new hour costs EGP {{PRICE_NEW}}.',
    '',
    '## Swaps',
    'audience: normal',
    'pages: swap-groups',
    'questions: swap',
    'Text.',
  ].join('\r\n');

  it('reads one entry per heading with its metadata and text', () => {
    const [paying, swaps] = parseKb(markdown, 'advising.md');
    assert.deepEqual(paying, {
      title: 'Paying',
      audience: 'advising',
      pages: ['payment-requests', 'wallet'],
      questions: ['how do I pay', 'ezay adfa3'],
      body: 'Open {{page:payment-requests}}. A new hour costs EGP {{PRICE_NEW}}.',
      source: 'advising.md',
    });
    assert.equal(swaps.audience, 'normal');
    assert.equal(parseKb(markdown).length, 2);
  });

  it('fills page links and values, and refuses anything unknown', () => {
    const context = { pages: SITE_PAGES, constants: { PRICE_NEW: '800' } };
    assert.equal(
      resolvePlaceholders('Open {{page:payment-requests}}: EGP {{PRICE_NEW}}.', context),
      'Open [Payment requests](/payment-requests): EGP 800.'
    );
    assert.throws(() => resolvePlaceholders('{{page:nope}}', context), /Unknown page/);
    assert.throws(() => resolvePlaceholders('{{page:receipt}}', context), /needs an id/);
    assert.throws(() => resolvePlaceholders('{{PRICE_OLD}}', context), /Unknown value/);
    assert.throws(() => resolvePlaceholders('{{APP_URL}}/x', context), /Unknown value/);
  });
});
