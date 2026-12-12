// Tools: the student's exams (exams module), current term. Every student has an exam timetable;
// only advising students have exam clashes (normal students sort out their own exams).
//   - get_my_exam_timetable, get_my_exam_clashes and get_exam_clash_options only read.
//   - propose_exams_to_calendar, propose_exam_clash_choice and propose_exam_clash_withdraw prepare a
//     card (actions/): nothing is added, chosen or withdrawn until the student confirms on it.
// The model never sees an id: a clash is named by its kind and one of its course codes, an option by
// the courses it moves; the tool finds the ids on the server.
import { getCase, getTimetable, listCases } from '../../exams/exams.service.js';
import { clashChoiceSchema, clashRefSchema, examClashesQuerySchema, examsToCalendarSchema } from '../chatbot.validation.js';
import {
  actionCard, clashOptionsForModel, examClashesForModel, examRowsToEvents, examTimetableForModel,
  findClashByCourse, pickExamRows, planByMovedCourses, proposalForModel,
} from '../chatbot.rules.js';
import { proposeAction } from '../actions/index.js';
import { currentTerm } from './terms.tools.js';
import { checked, withCard } from './common.js';

const NO_TERM = 'No term is running right now, so there is no exam timetable';
const KIND = { type: 'string', enum: ['midterm', 'final'], description: 'Which exams clash: midterm or final' };
const COURSE = { type: 'string', description: "One course of that clash, as its code (e.g. 'CSEN 701')" };

// The student's exam timetable of the current term, or { error }
async function myTimetable(user) {
  const term = await currentTerm();
  if (!term) return { error: NO_TERM };
  return getTimetable(user, { termId: term._id });
}

// The student's clash (not resolved) of this kind with this course, or { error } saying there is none
async function myClash(user, { kind, courseCode }) {
  const cases = (await listCases(user, {})).filter((c) => c.status !== 'Resolved');
  const clash = findClashByCourse(cases, kind, courseCode);
  if (clash) return clash;
  const yours = examClashesForModel(cases).clashes.map((c) => `${c.kind}: ${c.exams.map((e) => e.course).join(' and ')}`);
  return { error: `You have no ${kind} clash with ${courseCode}.${yours.length ? ` Your clashes: ${yours.join('; ')}` : ' You have no exam clashes.'}` };
}

export const examsTools = [
  {
    name: 'get_my_exam_timetable',
    description:
      "The student's own midterms and finals of the current term, once the administrator published that schedule: each exam's course, kind (Midterm, Final, Alternate midterm, Make-up final), day and time (Cairo time), and a note when a clash changed it (moved to its final day or the make-up week, back-to-back, or a clash still to choose for). openClashes counts clashes still waiting for the student's choice. Use it for \"when are my exams?\", \"when is my CSEN 701 final?\", \"how many exams do I have next week?\". If nothing is published yet, say so: never guess exam dates.",
    schema: { type: 'object', properties: {}, additionalProperties: false },
    maxItems: 40,
    async run({ user }) {
      const timetable = await myTimetable(user);
      return timetable.error ? timetable : examTimetableForModel(timetable);
    },
  },
  {
    name: 'propose_exams_to_calendar',
    description:
      "Prepares the student's exams from their exam timetable (the published ones, from today on) to add to the \"GUC Schedule\" calendar in their Google Calendar, all on one card; it adds nothing. kinds: only midterms or only finals (both when left out); courseCodes: only these courses (all when left out). The days and times come from the timetable: never ask the student for them, and never use propose_calendar_event for official exams. An error says what is wrong (nothing published, no exam left, Google Calendar not connected). On success a card with an \"Add to Google Calendar\" button appears under your answer; only the student's click adds the exams, and exams already in their calendar are skipped.",
    schema: {
      type: 'object',
      properties: {
        kinds: { type: 'array', items: { type: 'string', enum: ['midterm', 'final'] }, description: 'Only these kinds of exams (both when left out)' },
        courseCodes: { type: 'array', items: { type: 'string' }, description: "Only these courses, e.g. ['CSEN 701'] (all when left out)" },
      },
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(examsToCalendarSchema, input);
      if (error) return { error };
      const timetable = await myTimetable(ctx.user);
      if (timetable.error) return timetable;
      if (!timetable.published.length) return { error: "This term's exam schedule is not published yet, so there are no exams to add" };
      const rows = pickExamRows(timetable.rows, value, timetable.today);
      if (!rows.length) return { error: 'None of the student\'s published exams from today on match this, so there is nothing to add' };
      const action = await proposeAction(ctx, 'examEvents', { events: examRowsToEvents(rows) });
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
  {
    name: 'get_my_exam_clashes',
    description:
      "The student's exam clashes (two or more of their exams at the same time), opened when midterms or finals are published: the exams, the status (Open: they must choose how to sit them; Awaiting approval: a back-to-back request waits for the coordinator; Arranged; Resolved: the schedule changed and they no longer clash), the deadline to choose (3 days before the exams), what was chosen, and the hall once back-to-back is approved. status filters them. Use it for \"do I have an exam clash?\", \"what happened to my clash?\".",
    schema: {
      type: 'object',
      properties: { status: { type: 'string', enum: ['Open', 'Awaiting approval', 'Arranged', 'Resolved'] } },
      additionalProperties: false,
    },
    maxItems: 20,
    async run({ user }, input = {}) {
      const { value, error } = checked(examClashesQuerySchema, input);
      if (error) return { error };
      return examClashesForModel(await listCases(user, value));
    },
  },
  {
    name: 'get_exam_clash_options',
    description:
      "One exam clash of the student with the ways to sit it while it is Open, each checked: back-to-back in one hall (moveCourses: [], needs the coordinator's approval), or moving an exam to its alternative (an alternate midterm on its final's day, or the make-up final in the first week of next semester), arranged at once. Each option: what it does, whether it is valid, why not (cannotBecause) and warnings (e.g. a make-up delays the grade). Name the clash by its kind and any one of its courses. Use it for \"what are my options for my clash?\", \"can I take CSEN 701 in the make-up?\". Recommend only valid options, and say their warnings.",
    schema: {
      type: 'object',
      properties: { kind: KIND, courseCode: COURSE },
      required: ['kind', 'courseCode'],
      additionalProperties: false,
    },
    async run({ user }, input = {}) {
      const { value, error } = checked(clashRefSchema, input);
      if (error) return { error };
      const clash = await myClash(user, value);
      if (clash.error) return clash;
      const full = await getCase(user, clash.id);
      const view = clashOptionsForModel(full);
      if (full.status !== 'Open') return { ...view, note: `This clash is ${full.status}: there is nothing to choose now.` };
      if (!full.canChoose) return { ...view, note: `The deadline to choose (${full.deadline}) has passed: the student must contact the coordinator.` };
      return view;
    },
  },
  {
    name: 'propose_exam_clash_choice',
    description:
      "Prepares the student's choice of how to sit an Open exam clash, for them to confirm; it chooses nothing. Call get_exam_clash_options first, and copy moveCourses from the option the student picked ([] for back-to-back). note: an optional short note for the coordinator (back-to-back only). An error says what to fix (not valid, deadline passed, already chosen). On success a card with a \"Confirm this way\" button appears under your answer; only the student's click saves it. Back-to-back then waits for the coordinator's approval; the other options are arranged at once.",
    schema: {
      type: 'object',
      properties: {
        kind: KIND,
        courseCode: COURSE,
        moveCourses: { type: 'array', items: { type: 'string' }, description: 'The courses the option moves, copied from get_exam_clash_options ([] = back-to-back)' },
        note: { type: 'string', description: 'A short note for the coordinator (optional)' },
      },
      required: ['kind', 'courseCode', 'moveCourses'],
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(clashChoiceSchema, input);
      if (error) return { error };
      const clash = await myClash(ctx.user, value);
      if (clash.error) return clash;
      const full = await getCase(ctx.user, clash.id);
      const plan = planByMovedCourses(full.plans, value.moveCourses);
      if (!plan) {
        const offered = full.plans.map((p) => (p.moved.length ? p.moved.map((m) => m.courseCode).join(' + ') : 'back-to-back'));
        return { error: full.status !== 'Open' ? `This clash is ${full.status}: there is nothing to choose now` : `That is not one of the options. The options are: ${offered.join('; ')}` };
      }
      const action = await proposeAction(ctx, 'examClashChoice', { caseId: String(full.id), planId: plan.id, ...(value.note ? { note: value.note } : {}) });
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
  {
    name: 'propose_exam_clash_withdraw',
    description:
      "Prepares taking back the student's back-to-back request that waits for the coordinator's approval (status Awaiting approval), so they can choose another way; it withdraws nothing. Name the clash by its kind and any one of its courses. On success a card with a \"Withdraw request\" button appears under your answer; only the student's click withdraws it.",
    schema: {
      type: 'object',
      properties: { kind: KIND, courseCode: COURSE },
      required: ['kind', 'courseCode'],
      additionalProperties: false,
    },
    async run(ctx, input = {}) {
      const { value, error } = checked(clashRefSchema, input);
      if (error) return { error };
      const clash = await myClash(ctx.user, value);
      if (clash.error) return clash;
      const action = await proposeAction(ctx, 'examClashWithdraw', { caseId: String(clash.id) });
      return withCard(proposalForModel(action), actionCard(action));
    },
  },
];
