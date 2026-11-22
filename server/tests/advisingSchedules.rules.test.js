// Unit tests for the advising draft-schedule rules (reqs 62, 71; no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  draftBlocker, canOpenDraft, creditHours, addCourseBlocker, removeCourseBlocker, saveBlocker, attachSlots,
  readyBlocker, courseListIssues, hoursIssue, readinessIssues,
} from '../src/modules/advisingSchedules/advisingSchedules.rules.js';

const advising = { role: 'student', studentType: 'advising', isActive: true, advisorId: 'adv1' };

// ---------- req 62 ----------

test('a draft can be created for an active advising student with no schedule in the term', () => {
  assert.equal(draftBlocker(advising, null), null);
});

test('a draft cannot be created when the student already has a schedule in the term, whatever its status', () => {
  assert.equal(draftBlocker(advising, { status: 'Draft' }), 'already has a schedule in this term (status Draft)');
  assert.equal(
    draftBlocker(advising, { status: 'Ready for Student Review' }),
    'already has a schedule in this term (status Ready for Student Review)'
  );
});

test('a draft cannot be created for a normal student, a deactivated one, or a non-student', () => {
  assert.equal(draftBlocker({ ...advising, studentType: 'normal' }, null), 'is not an advising student');
  assert.equal(draftBlocker({ ...advising, isActive: false }, null), 'has a deactivated account');
  assert.equal(draftBlocker({ ...advising, role: 'advisor' }, null), 'not a student');
});

test('a coordinator and the student\'s own advisor may create the draft, another advisor may not', () => {
  assert.equal(canOpenDraft({ role: 'coordinator', id: 'c1' }, advising), true);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv1' }, advising), true);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv2' }, advising), false);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv1' }, { ...advising, advisorId: undefined }), false);
});

// ---------- credit hours (reqs 71, 73) ----------

test('remaining is allowed + extra - selected', () => {
  assert.deepEqual(creditHours({ selected: 20, allowed: 30, extra: 3 }), {
    selected: 20, allowed: 30, extra: 3, limit: 33, remaining: 13, overLimit: false, warning: null,
  });
});

test('exactly at the limit is not over it', () => {
  const hours = creditHours({ selected: 30, allowed: 30, extra: 0 });
  assert.equal(hours.remaining, 0);
  assert.equal(hours.overLimit, false);
  assert.equal(hours.warning, null);
});

test('over the limit: remaining goes negative, with a warning', () => {
  assert.deepEqual(creditHours({ selected: 36, allowed: 30, extra: 3 }), {
    selected: 36, allowed: 30, extra: 3, limit: 33, remaining: -3, overLimit: true,
    warning: 'Over the limit by 3 hour(s): 36 selected, 33 allowed (30 + 3 extra)',
  });
});

test('no allowance for the semester: no limit', () => {
  assert.deepEqual(creditHours({ selected: 8, allowed: null, extra: 0 }), {
    selected: 8, allowed: null, extra: 0, limit: null, remaining: null, overLimit: false, warning: null,
  });
});

// ---------- req 71 ----------

const groups = (...keys) => keys.map((key) => ({ major: key.split('-')[0], semester: Number(key.split('-')[1]) }));
const eligible = {
  courses: [
    // off1: DMET only; off2: shared by CSEN and DMET
    { courseCode: 'CSEN 501', offerings: [{ offeringId: 'off1', eligibleGroups: groups('DMET-5') }, { offeringId: 'off2', eligibleGroups: groups('CSEN-5', 'DMET-5') }] },
    // only a DMET offering
    { courseCode: 'DMET 502', offerings: [{ offeringId: 'off5', eligibleGroups: groups('DMET-5') }] },
  ],
  excluded: [{ courseCode: 'CSEN 601', reasons: ['Prerequisite(s) not completed: CSEN 501'] }],
};
const input = (changes = {}) => ({
  schedule: { status: 'Draft' },
  courseId: 'c501',
  courseCode: 'CSEN 501',
  courseHours: 4,
  offeringId: 'off2',
  studentMajor: 'CSEN',
  draftCourseIds: [],
  mandatoryCodes: ['CSEN 401'],
  eligible,
  hours: creditHours({ selected: 20, allowed: 30, extra: 0 }),
  ...changes,
});

test('an offering for another major only: 400, pointing to the student\'s major\'s offering when there is one', () => {
  const otherOffering = addCourseBlocker(input({ offeringId: 'off1' }));
  assert.equal(otherOffering.status, 400);
  assert.equal(otherOffering.message, 'This offering of CSEN 501 is for DMET only; pick its CSEN offering instead');

  const noOffering = addCourseBlocker(input({ courseId: 'd502', courseCode: 'DMET 502', offeringId: 'off5' }));
  assert.equal(noOffering.status, 400);
  assert.equal(noOffering.message, 'This offering of DMET 502 is for DMET only; there is no offering for CSEN this term');
});

test('an offering shared by several majors counts for each of them', () => {
  assert.equal(addCourseBlocker(input({ offeringId: 'off2', studentMajor: 'DMET' })), null);
});

test('an eligible course that fits the hours can be added', () => {
  assert.equal(addCourseBlocker(input()), null);
});

test('a Reopened schedule is editable too', () => {
  assert.equal(addCourseBlocker(input({ schedule: { status: 'Reopened' } })), null);
});

test('no draft yet: 404, create it first', () => {
  const problem = addCourseBlocker(input({ schedule: null }));
  assert.equal(problem.status, 404);
  assert.match(problem.message, /create the draft first/);
});

test('a schedule that is not editable: 409', () => {
  const problem = addCourseBlocker(input({ schedule: { status: 'Ready for Student Review' } }));
  assert.equal(problem.status, 409);
  assert.match(problem.message, /Ready for Student Review/);
});

test('a course already in the draft: 409', () => {
  const problem = addCourseBlocker(input({ draftCourseIds: ['c501'] }));
  assert.equal(problem.status, 409);
  assert.equal(problem.message, 'CSEN 501 is already in the draft');
});

test('a mandatory course: 400, it goes in through the mandatory list', () => {
  const problem = addCourseBlocker(input({ courseId: 'c401', courseCode: 'CSEN 401', offeringId: 'off9' }));
  assert.equal(problem.status, 400);
  assert.equal(problem.message, 'CSEN 401 is a mandatory course; add it from the mandatory list');
});

test('a course left out of the eligible list: 400 with Team 3\'s reasons', () => {
  const problem = addCourseBlocker(input({ courseId: 'c601', courseCode: 'CSEN 601', offeringId: 'off8' }));
  assert.equal(problem.status, 400);
  assert.equal(problem.message, 'CSEN 601 is not eligible: Prerequisite(s) not completed: CSEN 501');
});

test('a course outside the student\'s curriculum: 400', () => {
  const problem = addCourseBlocker(input({ courseId: 'd101', courseCode: 'DMET 101', offeringId: 'off7' }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /not in the curriculum/);
});

test('an offering that is not published in this term: 400', () => {
  const problem = addCourseBlocker(input({ offeringId: 'off3' }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /not a published offering in this term/);
});

test('a course that does not fit the remaining hours: 400', () => {
  const problem = addCourseBlocker(input({ hours: creditHours({ selected: 28, allowed: 30, extra: 0 }) }));
  assert.equal(problem.status, 400);
  assert.equal(problem.message, 'CSEN 501 (4 hours) does not fit: 28 of 30 hours are selected, 2 remain');
});

test('exactly filling the limit is allowed, and extra hours raise the limit', () => {
  assert.equal(addCourseBlocker(input({ hours: creditHours({ selected: 26, allowed: 30, extra: 0 }) })), null);
  assert.equal(addCourseBlocker(input({ hours: creditHours({ selected: 28, allowed: 30, extra: 3 }) })), null);
});

test('when the allowance is used up, nothing more can be added', () => {
  const problem = addCourseBlocker(input({ hours: creditHours({ selected: 30, allowed: 30, extra: 0 }) }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /uses all 30 allowed hours.*without approved extra hours/);
});

test('when the draft is already over the limit, nothing more can be added', () => {
  const problem = addCourseBlocker(input({ hours: creditHours({ selected: 33, allowed: 30, extra: 0 }) }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /without approved extra hours/);
});

test('no allowance for the semester: the hours are not checked', () => {
  assert.equal(addCourseBlocker(input({ hours: creditHours({ selected: 60, allowed: null, extra: 0 }) })), null);
});

// ---------- req 72 ----------

const removal = (changes = {}) => ({
  schedule: { status: 'Draft' },
  draftCourse: { course: 'c501', mandatory: false },
  courseCode: 'CSEN 501',
  ...changes,
});

test('a non-mandatory course in an editable draft can be removed (Draft or Reopened)', () => {
  assert.equal(removeCourseBlocker(removal()), null);
  assert.equal(removeCourseBlocker(removal({ schedule: { status: 'Reopened' } })), null);
});

test('removing with no draft: 404', () => {
  const problem = removeCourseBlocker(removal({ schedule: null }));
  assert.equal(problem.status, 404);
  assert.match(problem.message, /no draft schedule/);
});

test('removing from a schedule that is not editable: 409', () => {
  const problem = removeCourseBlocker(removal({ schedule: { status: 'Processed' } }));
  assert.equal(problem.status, 409);
  assert.match(problem.message, /Processed/);
});

test('removing a course that is not in the draft: 404', () => {
  const problem = removeCourseBlocker(removal({ draftCourse: null }));
  assert.equal(problem.status, 404);
  assert.equal(problem.message, 'CSEN 501 is not in the draft');
});

test('removing a mandatory course: 400, it needs a removal request', () => {
  const problem = removeCourseBlocker(removal({ draftCourse: { course: 'c401', mandatory: true }, courseCode: 'CSEN 401' }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /mandatory course; it can only be removed through a removal request/);
});

// ---------- req 74 ----------

test('a Draft or Reopened schedule can be saved, as it is', () => {
  assert.equal(saveBlocker({ status: 'Draft' }), null);
  assert.equal(saveBlocker({ status: 'Reopened' }), null);
});

test('saving with no draft: 404', () => {
  const problem = saveBlocker(null);
  assert.equal(problem.status, 404);
  assert.match(problem.message, /create the draft first/);
});

test('saving a schedule that is no longer a draft: 409', () => {
  const problem = saveBlocker({ status: 'Ready for Student Review' });
  assert.equal(problem.status, 409);
  assert.match(problem.message, /only a Draft can be saved/);
});

test('each course gets the slots assigned to it; a course with none gets an empty list', () => {
  const courses = [{ courseCode: 'CSEN 501' }, { courseCode: 'CSEN 503' }];
  const slots = [
    { slotId: 's1', courseCode: 'CSEN 501', type: 'Lecture' },
    { slotId: 's2', courseCode: 'CSEN 501', type: 'Tutorial' },
    { slotId: 's3', courseCode: 'MATH 401', type: 'Lecture' },
  ];
  assert.deepEqual(attachSlots(courses, slots), [
    { courseCode: 'CSEN 501', slots: [slots[0], slots[1]] },
    { courseCode: 'CSEN 503', slots: [] },
  ]);
});

// ---------- req 80 ----------

test('a Draft or a Reopened schedule may be marked ready; others not', () => {
  assert.equal(readyBlocker({ status: 'Draft' }), null);
  assert.equal(readyBlocker({ status: 'Reopened' }), null);
  assert.equal(readyBlocker(null).status, 404);
  const problem = readyBlocker({ status: 'Ready for Student Review' });
  assert.equal(problem.status, 409);
  assert.match(problem.message, /already Ready for Student Review/);
});

test('a course in the list with no slots, and slots of a course not in the list, are blocking', () => {
  const courses = [{ courseCode: 'CSEN 501' }, { courseCode: 'CSEN 503' }];
  const slots = [{ courseCode: 'CSEN 501' }, { courseCode: 'MATH 401' }];
  assert.deepEqual(courseListIssues(courses, slots), [
    { type: 'missingSlot', severity: 'blocking', courseCode: 'CSEN 503', message: 'CSEN 503 has no lecture, tutorial or lab assigned' },
    { type: 'notInCourseList', severity: 'blocking', courseCode: 'MATH 401', message: "MATH 401 has slots but is not in the draft's course list" },
  ]);
});

test('every listed course with slots and no extra slots: no course-list issue', () => {
  assert.deepEqual(courseListIssues([{ courseCode: 'CSEN 501' }], [{ courseCode: 'CSEN 501' }, { courseCode: 'CSEN 501' }]), []);
});

test('hours: within the limit no issue; over it blocking; no allowance a warning', () => {
  assert.equal(hoursIssue(creditHours({ selected: 30, allowed: 30, extra: 0 })), null);
  const over = hoursIssue(creditHours({ selected: 32, allowed: 30, extra: 0 }));
  assert.equal(over.severity, 'blocking');
  assert.match(over.message, /Over the limit by 2/);
  assert.equal(hoursIssue(creditHours({ selected: 8, allowed: null })).severity, 'warning');
});

test('Team 3\'s credit-hour issue is replaced by ours (only active extra hours count); the rest is split', () => {
  const team3 = [
    { type: 'clash', severity: 'blocking', message: 'A overlaps B' },
    { type: 'creditHours', severity: 'blocking', message: 'over by approved hours' },
    { type: 'lectureGroupMismatch', severity: 'warning', message: 'other lecture group' },
  ];
  const ours = [{ type: 'missingSlot', severity: 'blocking', message: 'X has no lecture, tutorial or lab assigned' }];
  const { blocking, warnings } = readinessIssues(team3, ours);
  assert.deepEqual(blocking.map((i) => i.type), ['clash', 'missingSlot']);
  assert.deepEqual(warnings.map((i) => i.type), ['lectureGroupMismatch']);
});

test('"no courses yet" from Team 3 is dropped when the course list has courses, kept when it is empty', () => {
  const team3 = [{ type: 'emptySchedule', severity: 'blocking', message: 'The schedule has no courses yet' }];
  assert.equal(readinessIssues(team3, [], { hasCourses: true }).blocking.length, 0);
  assert.equal(readinessIssues(team3, [], { hasCourses: false }).blocking.length, 1);
});

test('a course Team 3 already reports as missing parts is not reported again by the course-list check', () => {
  const team3 = [
    { type: 'missingSlot', severity: 'blocking', courseCode: 'CSEN 601', message: 'CSEN 601 has no Lecture assigned' },
    { type: 'missingSlot', severity: 'blocking', courseCode: 'CSEN 601', message: 'CSEN 601 has no Tutorial assigned' },
  ];
  const ours = [
    { type: 'missingSlot', severity: 'blocking', courseCode: 'CSEN 601', message: 'CSEN 601 has no lecture, tutorial or lab assigned' },
    { type: 'missingSlot', severity: 'blocking', courseCode: 'CSEN 603', message: 'CSEN 603 has no lecture, tutorial or lab assigned' },
    { type: 'notInCourseList', severity: 'blocking', courseCode: 'MATH 401', message: 'MATH 401 has slots but is not in the course list' },
  ];
  const { blocking } = readinessIssues(team3, ours, { hasCourses: true });
  assert.deepEqual(blocking.map((i) => i.message), [
    'CSEN 601 has no Lecture assigned',
    'CSEN 601 has no Tutorial assigned',
    'CSEN 603 has no lecture, tutorial or lab assigned',
    'MATH 401 has slots but is not in the course list',
  ]);
});
