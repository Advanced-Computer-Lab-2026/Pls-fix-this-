// Unit tests for the advising draft-schedule rules (reqs 62, 71; no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftBlocker, canOpenDraft, addCourseBlocker } from '../src/modules/advisingSchedules/advisingSchedules.rules.js';

const advising = { role: 'student', studentType: 'advising', isActive: true, advisorId: 'adv1' };

// ---------- req 62 ----------

test('a draft can be opened for an active advising student with no schedule yet', () => {
  assert.equal(draftBlocker(advising, null), null);
});

test('an existing Draft can be reopened', () => {
  assert.equal(draftBlocker(advising, { status: 'Draft' }), null);
});

test('a draft cannot be opened for a normal student, a deactivated one, or a non-student', () => {
  assert.equal(draftBlocker({ ...advising, studentType: 'normal' }, null), 'is not an advising student');
  assert.equal(draftBlocker({ ...advising, isActive: false }, null), 'has a deactivated account');
  assert.equal(draftBlocker({ ...advising, role: 'advisor' }, null), 'not a student');
});

test('a draft cannot be opened once the schedule is past Draft', () => {
  assert.equal(
    draftBlocker(advising, { status: 'Ready for Student Review' }),
    'already has a schedule in status Ready for Student Review'
  );
});

test('a coordinator and the student\'s own advisor may open the draft, another advisor may not', () => {
  assert.equal(canOpenDraft({ role: 'coordinator', id: 'c1' }, advising), true);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv1' }, advising), true);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv2' }, advising), false);
  assert.equal(canOpenDraft({ role: 'advisor', id: 'adv1' }, { ...advising, advisorId: undefined }), false);
});

// ---------- req 71 ----------

const eligible = {
  courses: [{ courseCode: 'CSEN 501', offerings: [{ offeringId: 'off1' }, { offeringId: 'off2' }] }],
  excluded: [
    { courseCode: 'CSEN 601', reasons: ['Prerequisite(s) not completed: CSEN 501'] },
    { courseCode: 'CSEN 401', reasons: ['Mandatory candidate (failed or unattended): chosen from the mandatory list'] },
  ],
};
const input = (changes = {}) => ({
  schedule: { status: 'Draft' },
  eligible,
  courseId: 'c501',
  courseCode: 'CSEN 501',
  offeringId: 'off2',
  draftCourseIds: [],
  ...changes,
});

test('an eligible course with one of its published offerings can be added', () => {
  assert.equal(addCourseBlocker(input()), null);
});

test('no draft yet: 404, open it first', () => {
  const problem = addCourseBlocker(input({ schedule: null }));
  assert.equal(problem.status, 404);
  assert.match(problem.message, /open the draft first/);
});

test('a schedule past Draft: 409', () => {
  const problem = addCourseBlocker(input({ schedule: { status: 'Ready for Student Review' } }));
  assert.equal(problem.status, 409);
  assert.match(problem.message, /Ready for Student Review/);
});

test('a course already in the draft: 409', () => {
  const problem = addCourseBlocker(input({ draftCourseIds: ['c501'] }));
  assert.equal(problem.status, 409);
  assert.equal(problem.message, 'CSEN 501 is already in the draft');
});

test('a course left out of the eligible list: 400 with Team 3\'s reasons', () => {
  const missingPrereq = addCourseBlocker(input({ courseId: 'c601', courseCode: 'CSEN 601', offeringId: 'off9' }));
  assert.equal(missingPrereq.status, 400);
  assert.equal(missingPrereq.message, 'CSEN 601 cannot be added: Prerequisite(s) not completed: CSEN 501');

  const mandatory = addCourseBlocker(input({ courseId: 'c401', courseCode: 'CSEN 401', offeringId: 'off8' }));
  assert.equal(mandatory.status, 400);
  assert.match(mandatory.message, /Mandatory candidate/);
});

test('a course outside the student\'s curriculum: 400', () => {
  const problem = addCourseBlocker(input({ courseId: 'd101', courseCode: 'DMET 101', offeringId: 'off7' }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /not in the curriculum/);
});

test('an offering of the course that is not published in this term: 400', () => {
  const problem = addCourseBlocker(input({ offeringId: 'off3' }));
  assert.equal(problem.status, 400);
  assert.match(problem.message, /not a published offering in this term/);
});
