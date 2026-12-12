// The assistant and the student's exams, pure parts (no database): the timetable and clash views the
// model reads (never an id), finding a clash and an option by course codes, the exams turned into
// calendar events, the cards' words for the three exam actions, and the prompt and guard wording.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOOL_ACTIVITY, TOOL_PAGES, actionCard, actionOutcomeText, cardNote, clashOptionsForModel, courseCodeKey,
  examClashesForModel, examRowsToEvents, examTimetableForModel, findClashByCourse, notConfirmableReason,
  pickExamRows, planByMovedCourses, proposalForModel, toolNamesFor, toolResultText,
} from '../src/modules/chatbot/chatbot.rules.js';
import { buildSystemPrompt } from '../src/modules/chatbot/agent/systemPrompt.js';
import { TOPIC_GUARD_PROMPT } from '../src/modules/chatbot/agent/guardrails.js';
import { ACTIVITY_VIEWS } from '../../client/src/components/chatbot/chatSteps.js';

const ID = (c) => c.repeat(24);
const NOW = new Date('2026-12-12T10:00:00Z');
const HOUR = 60 * 60 * 1000;
const NO_ID = /[a-f0-9]{24}/;

const row = (over) => ({
  id: ID('1'), kind: 'final', courseId: ID('2'), courseCode: 'CSEN 701', courseName: 'Embedded Systems',
  date: '2027-01-10', startTime: '09:00', endTime: '12:00', durationMinutes: 180, label: 'Final', note: null, arrangement: null, caseId: null,
  ...over,
});
const rows = [
  row({ id: ID('3'), kind: 'midterm', label: 'Midterm', date: '2026-12-10', startTime: '13:00', endTime: '15:00' }), // already over
  row({ id: ID('4'), kind: 'midterm', courseCode: 'MATH 203', courseName: 'Math IV', label: 'Midterm', date: '2026-12-20', startTime: '09:00', endTime: '11:00', caseId: ID('5') }),
  row(),
  row({ id: ID('6'), kind: 'midterm', courseCode: 'CSEN 905', courseName: 'Vision', label: 'Alternate midterm', date: '2027-01-12', startTime: null, endTime: null, note: 'On the day of its final', arrangement: 'alternate_midterm' }),
];

const clash = {
  id: ID('7'), kind: 'midterm', term: { id: ID('8'), name: 'Winter 2026/2027' },
  exams: [
    { id: ID('9'), courseId: ID('a'), courseCode: 'CSEN 701', courseName: 'Embedded Systems', date: '2026-12-20', startTime: '09:00', endTime: '11:00' },
    { id: ID('b'), courseId: ID('c'), courseCode: 'MATH 203', courseName: 'Math IV', date: '2026-12-20', startTime: '09:00', endTime: '11:00' },
  ],
  status: 'Open', deadline: '2026-12-17', canChoose: true, canWithdraw: false, choice: null, decision: null,
  plans: [
    { id: 'back-to-back', moved: [], backToBack: ['CSEN 701', 'MATH 203'], needsApproval: true, valid: true, blockers: [], warnings: [], summary: 'CSEN 701 and MATH 203 back-to-back (4 hours)' },
    { id: ID('a'), moved: [{ courseId: ID('a'), courseCode: 'CSEN 701', kind: 'alternate_midterm', date: '2027-01-10', startTime: '06:00' }], needsApproval: false, valid: true, blockers: [], warnings: [], summary: 'CSEN 701 midterm on its final day' },
    { id: ID('c'), moved: [{ courseId: ID('c'), courseCode: 'MATH 203', kind: 'alternate_midterm', date: '2027-01-11', startTime: null }], needsApproval: false, valid: false, blockers: ['On 2027-01-11 you already sit the PHYS 101 final'], warnings: [], summary: 'MATH 203 midterm on its final day' },
  ],
};

describe('exams for the model', () => {
  it('shows the timetable without ids, with a time or why there is none', () => {
    const view = examTimetableForModel({ term: { id: ID('8'), name: 'Winter 2026/2027' }, today: '2026-12-12', published: ['midterm', 'final'], openClashes: 1, rows });
    assert.equal(view.exams.length, 4);
    assert.deepEqual(view.exams[2], { course: 'CSEN 701', name: 'Embedded Systems', exam: 'Final', date: '2027-01-10', time: '09:00-12:00' });
    assert.match(view.exams[3].time, /on the day of its final/);
    assert.doesNotMatch(toolResultText(view), NO_ID);
    const empty = examTimetableForModel({ term: { name: 'Winter' }, published: [], rows: [] });
    assert.match(empty.note, /not published yet/);
  });

  it('shows the clashes and their options without ids', () => {
    const list = examClashesForModel([clash]);
    assert.equal(list.clashes[0].status, 'Open');
    assert.equal(list.clashes[0].deadlineToChoose, '2026-12-17');
    const options = clashOptionsForModel(clash);
    assert.deepEqual(options.options.map((o) => o.moveCourses), [[], ['CSEN 701'], ['MATH 203']]);
    assert.equal(options.options[0].needsCoordinatorApproval, true);
    assert.deepEqual(options.options[2].cannotBecause, ['On 2027-01-11 you already sit the PHYS 101 final']);
    assert.doesNotMatch(toolResultText(options), NO_ID);
    assert.equal(examClashesForModel([]).note, 'No exam clashes.');
  });

  it('finds a clash by its kind and any of its courses, written any way', () => {
    assert.equal(courseCodeKey(' csen  701 '), 'CSEN701');
    assert.equal(findClashByCourse([clash], 'midterm', 'math203'), clash);
    assert.equal(findClashByCourse([clash], 'final', 'MATH 203'), null);
    assert.equal(findClashByCourse([clash], 'midterm', 'PHYS 101'), null);
  });

  it('finds an option by the courses it moves ([] is back-to-back)', () => {
    assert.equal(planByMovedCourses(clash.plans, []).id, 'back-to-back');
    assert.equal(planByMovedCourses(clash.plans, ['csen 701']).id, ID('a'));
    assert.equal(planByMovedCourses(clash.plans, ['CSEN 701', 'MATH 203']), null);
  });
});

describe('exams as calendar events', () => {
  it('keeps the exams of the kinds and courses asked, from today on', () => {
    assert.equal(pickExamRows(rows, {}, '2026-12-12').length, 3);
    assert.deepEqual(pickExamRows(rows, { kinds: ['final'] }, '2026-12-12').map((r) => r.courseCode), ['CSEN 701']);
    assert.deepEqual(pickExamRows(rows, { courseCodes: ['math203'] }, '2026-12-12').map((r) => r.label), ['Midterm']);
  });

  it('turns rows into one-time events with a key per exam and time; a row without a time is all day', () => {
    const [math, final, alternate] = examRowsToEvents(pickExamRows(rows, {}, '2026-12-12'));
    assert.deepEqual(final, {
      title: 'CSEN 701 Final', date: '2027-01-10', startTime: '09:00', endTime: '12:00',
      notes: 'Embedded Systems', key: `exam:${ID('1')}:2027-01-10:09:00`,
    });
    assert.equal(math.title, 'MATH 203 Midterm');
    assert.equal(alternate.allDay, true);
    assert.equal(alternate.startTime, undefined);
    assert.equal(alternate.notes, 'Vision. On the day of its final');
    assert.match(alternate.key, /:day$/);
  });
});

describe('the exam actions: model view, outcome lines and notes', () => {
  const base = { status: 'proposed', createdAt: new Date(NOW.getTime() - HOUR) };
  const examEvents = {
    ...base, _id: ID('d'), kind: 'examEvents',
    details: {
      events: [{ title: 'CSEN 701 Final', date: '2027-01-10', startTime: '09:00', endTime: '12:00' }, { title: 'CSEN 905 Alternate midterm', date: '2027-01-12', allDay: true }],
      count: 2, calendarName: 'GUC Schedule',
    },
  };
  const choice = {
    ...base, _id: ID('e'), kind: 'examClashChoice',
    details: { kind: 'midterm', exams: clash.exams.map(({ courseCode }) => ({ courseCode })), summary: 'CSEN 701 and MATH 203 back-to-back (4 hours)', needsApproval: true, warnings: [], deadline: '2026-12-17' },
  };
  const withdraw = { ...base, _id: ID('f'), kind: 'examClashWithdraw', details: { ...choice.details } };

  it('tells the model what each card holds and that nothing happened yet, without ids or keys', () => {
    const events = proposalForModel(examEvents);
    assert.match(events.prepared, /2 exams/);
    assert.deepEqual(events.exams, ['CSEN 701 Final: 2027-01-10 09:00-12:00', 'CSEN 905 Alternate midterm: 2027-01-12 (all day)']);
    assert.match(events.notAddedYet, /never say they were added/);
    assert.match(proposalForModel(choice).afterConfirming, /coordinator's approval/);
    assert.match(proposalForModel(choice).notChosenYet, /never say it was chosen/);
    assert.match(proposalForModel(withdraw).notWithdrawnYet, /never say it was withdrawn/);
    for (const action of [examEvents, choice, withdraw]) assert.doesNotMatch(toolResultText(proposalForModel(action)), NO_ID);
  });

  it('says what happened in fixed words', () => {
    assert.equal(
      actionOutcomeText({ ...examEvents, status: 'done', result: { added: [{}], skipped: [{}] } }),
      'Done: 1 exam added to the "GUC Schedule" calendar in your Google Calendar; 1 exam was already there.'
    );
    assert.equal(actionOutcomeText({ ...examEvents, status: 'done', result: { added: [], skipped: [{}, {}] } }), 'Done: nothing new was added; 2 exams were already there.');
    assert.match(actionOutcomeText({ ...examEvents, status: 'failed', error: 'Google Calendar is not connected' }), /were not added to your Google Calendar: Google Calendar is not connected/);
    assert.match(actionOutcomeText({ ...choice, status: 'done' }), /^Done: you asked to sit midterm clash of CSEN 701 and MATH 203: .* waits for the coordinator's approval/);
    assert.match(actionOutcomeText({ ...choice, status: 'done', details: { ...choice.details, needsApproval: false } }), /is arranged/);
    assert.match(actionOutcomeText({ ...withdraw, status: 'done' }), /withdrawn\. Choose another way to sit them before 2026-12-17/);
  });

  it('notes each card and its state for the model, and why a done card cannot be confirmed again', () => {
    assert.match(cardNote(actionCard(examEvents, NOW)), /proposed adding 2 exams \(CSEN 701 Final, CSEN 905 Alternate midterm\).*not added yet/);
    assert.match(cardNote(actionCard({ ...choice, status: 'done' }, NOW)), /it is their choice now/);
    assert.match(cardNote(actionCard({ ...withdraw, status: 'dismissed' }, NOW)), /still waiting for approval/);
    assert.match(notConfirmableReason({ ...examEvents, status: 'done' }, NOW), /already added/);
    assert.match(notConfirmableReason({ ...choice, status: 'done' }, NOW), /already chosen/);
  });
});

describe('exam tools, prompt and guard', () => {
  const profile = (studentType) => ({
    studentType, fullName: 'Ali Hassan', currentSemester: 7, academicStanding: 'good_standing',
    assignedAdvisor: studentType === 'advising' ? { fullName: 'Hoda Samir', gucEmail: 'h@guc.edu.eg' } : null,
  });

  it('gives every student the timetable and the calendar card, and only advising students the clash tools', () => {
    const clashTools = ['get_my_exam_clashes', 'get_exam_clash_options', 'propose_exam_clash_choice', 'propose_exam_clash_withdraw'];
    for (const type of ['normal', 'advising']) {
      assert.ok(toolNamesFor(type).includes('get_my_exam_timetable'));
      assert.ok(toolNamesFor(type).includes('propose_exams_to_calendar'));
    }
    for (const name of clashTools) {
      assert.ok(toolNamesFor('advising').includes(name), name);
      assert.ok(!toolNamesFor('normal').includes(name), name);
    }
    assert.equal(TOOL_ACTIVITY.get_my_exam_timetable, 'exams');
    assert.ok(ACTIVITY_VIEWS.exams, 'the widget has words for the exams activity');
    assert.equal(TOOL_PAGES.get_my_exam_timetable, '/my-exams');
    assert.equal(TOOL_PAGES.get_exam_clash_options, '/exam-clashes');
  });

  it('tells the model to use the timetable, never ask for exam times, and only advising students about clashes', () => {
    const normal = buildSystemPrompt({ profile: profile('normal'), pages: [] });
    const advising = buildSystemPrompt({ profile: profile('advising'), pages: [] });
    for (const prompt of [normal, advising]) {
      assert.match(prompt, /^You are VOTA \(Voice of the Advisely\)/);
      assert.match(prompt, /get_my_exam_timetable/);
      assert.match(prompt, /never guess or invent an exam date/);
      assert.match(prompt, /propose_exams_to_calendar/);
      assert.match(prompt, /Never ask for exam times and never use propose_calendar_event for official exams/);
    }
    assert.match(advising, /propose_exam_clash_choice/);
    assert.match(advising, /Recommend only the valid options/);
    assert.doesNotMatch(normal, /get_my_exam_clashes|propose_exam_clash_choice/);
  });

  it('lets questions about their own exams through the topic check, and still blocks exam tips', () => {
    assert.match(TOPIC_GUARD_PROMPT, /their own exams: their exam timetable/);
    assert.match(TOPIC_GUARD_PROMPT, /general study help and exam tips/);
  });
});
