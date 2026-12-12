// Unit tests for the exam-schedule and exam-clash rules (pure: no database)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  examsOverlap, clashGroups, cohortClashes, cohortConflicts, studentClashes, swapTimes, clashDiff, caseStatus,
  choiceDeadline, choiceOpen, reminderDue, alternateMidtermConflicts, newConflicts, resolutionPlans, describePlan, endTime, BACK_TO_BACK_LIMIT,
} from '../src/modules/exams/exams.rules.js';

const exam = (id, courseCode, date, startTime, durationMinutes = 120, cohorts = []) =>
  ({ id, courseId: `c-${courseCode}`, courseCode, date, startTime, durationMinutes, cohorts, kind: 'midterm' });

describe('exams rules: overlaps and clashes', () => {
  it('two exams clash only on the same day with overlapping times (back-to-back is fine)', () => {
    const a = exam('a', 'MATH 103', '2027-01-10', '09:00');
    assert.equal(examsOverlap(a, exam('b', 'CSEN 301', '2027-01-10', '10:30')), true);
    assert.equal(examsOverlap(a, exam('b', 'CSEN 301', '2027-01-10', '11:00')), false);
    assert.equal(examsOverlap(a, exam('b', 'CSEN 301', '2027-01-11', '09:00')), false);
    assert.equal(endTime('09:00', 180), '12:00');
  });

  it('groups exams that overlap one another, even through a third one', () => {
    const groups = clashGroups([
      exam('a', 'A 1', '2027-01-10', '09:00'),
      exam('b', 'B 1', '2027-01-10', '10:00'),
      exam('c', 'C 1', '2027-01-10', '10:45'),
      exam('d', 'D 1', '2027-01-11', '09:00'),
    ]);
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].map((e) => e.courseCode), ['A 1', 'B 1', 'C 1']);
  });

  it('finds clashes inside a major and semester, and for each registered student', () => {
    const exams = [
      exam('a', 'MATH 103', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 1 }]),
      exam('b', 'CSEN 102', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 1 }]),
      exam('c', 'CSEN 301', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 3 }, { major: 'DMET', semester: 3 }]),
    ];
    const cohorts = cohortClashes(exams);
    assert.equal(cohorts.length, 1);
    assert.equal(`${cohorts[0].major} ${cohorts[0].semester}`, 'CSEN 1');

    const students = studentClashes([{ student: 's1', courseIds: ['c-MATH 103', 'c-CSEN 301'] }, { student: 's2', courseIds: ['c-CSEN 301'] }], exams);
    assert.equal(students.length, 1);
    assert.equal(students[0].student, 's1');
  });

  it('an exam may not be put at the time of another exam of its major and semester', () => {
    const exams = [
      exam('a', 'MATH 103', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 1 }]),
      exam('c', 'CSEN 301', '2027-01-10', '12:00', 120, [{ major: 'CSEN', semester: 3 }, { major: 'DMET', semester: 3 }]),
    ];
    const moved = exam('b', 'CSEN 102', '2027-01-10', '10:00', 120, [{ major: 'CSEN', semester: 1 }]);
    const conflicts = cohortConflicts(moved, exams);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].exam.courseCode, 'MATH 103');
    // another semester at the same time is fine, and so is the exam's own old time
    assert.equal(cohortConflicts({ ...moved, date: '2027-01-11' }, exams).length, 0);
    assert.equal(cohortConflicts({ ...exams[0], startTime: '09:30' }, exams).length, 0);
    assert.equal(cohortConflicts(exam('d', 'PHYS 301', '2027-01-10', '12:30', 120, [{ major: 'DMET', semester: 3 }]), exams).length, 1);
  });

  it('a swap exchanges two exams\' times and reports what it creates and fixes', () => {
    const exams = [
      exam('a', 'MATH 103', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 1 }]),
      exam('b', 'CSEN 102', '2027-01-10', '12:00', 120, [{ major: 'CSEN', semester: 1 }]),
      exam('c', 'CSEN 301', '2027-01-10', '09:00', 120, [{ major: 'CSEN', semester: 3 }]),
    ];
    const swapped = swapTimes(exams, 'b', 'c');
    assert.equal(swapped[1].startTime, '09:00');
    assert.equal(swapped[2].startTime, '12:00');
    const { created, fixed } = clashDiff(cohortClashes(exams), cohortClashes(swapped));
    assert.equal(created.length, 1); // CSEN 1 now has MATH 103 and CSEN 102 together
    assert.equal(fixed.length, 0);
  });
});

describe('exams rules: clash cases', () => {
  it('a case the schedule no longer needs is resolved, whatever was chosen', () => {
    assert.equal(caseStatus({ choice: null, resolvedAt: new Date() }), 'Resolved');
    assert.equal(caseStatus({ choice: { needsApproval: false }, resolvedAt: new Date() }), 'Resolved');
  });

  it('an arranged alternate midterm follows its final; a busy or missing final day is a conflict', () => {
    const cases = [{ student: 's1', choice: { needsApproval: false, moved: [{ course: 'c-MATH 103', courseCode: 'MATH 103', kind: 'alternate_midterm' }] } }];
    const registrations = [{ student: 's1', courseIds: ['c-MATH 103', 'c-CSEN 301'] }];
    const finals = [exam('f1', 'MATH 103', '2027-01-10', '09:00', 180), exam('f2', 'CSEN 301', '2027-01-11', '09:00', 180)];
    const before = alternateMidtermConflicts({ cases, registrations, midterms: [], finals });
    assert.equal(before.length, 0);
    const busy = alternateMidtermConflicts({ cases, registrations, midterms: [], finals: [{ ...finals[0], date: '2027-01-11', startTime: '13:00' }, finals[1]] });
    assert.deepEqual(busy.map((c) => c.with), [['CSEN 301']]);
    assert.equal(newConflicts(before, busy).length, 1);
    assert.equal(newConflicts(busy, busy).length, 0);
    assert.equal(alternateMidtermConflicts({ cases, registrations, midterms: [], finals: [finals[1]] })[0].day, null);
  });

  it('the status follows the choice and the decision', () => {
    assert.equal(caseStatus({ choice: null }), 'Open');
    assert.equal(caseStatus({ choice: { needsApproval: true }, decision: null }), 'Awaiting approval');
    assert.equal(caseStatus({ choice: { needsApproval: true }, decision: { hall: 'H1' } }), 'Arranged');
    assert.equal(caseStatus({ choice: { needsApproval: false } }), 'Arranged');
  });

  it('a choice is open until 3 days before the exams; the reminder comes in the last 2 days, once', () => {
    const exams = [exam('a', 'A 1', '2027-01-10', '09:00')];
    assert.equal(choiceDeadline(exams), '2027-01-07');
    assert.equal(choiceOpen(exams, '2027-01-07'), true);
    assert.equal(choiceOpen(exams, '2027-01-08'), false);
    assert.equal(reminderDue({ choice: null }, exams, '2027-01-04'), false);
    assert.equal(reminderDue({ choice: null }, exams, '2027-01-05'), true);
    assert.equal(reminderDue({ choice: null, reminderSentAt: new Date() }, exams, '2027-01-05'), false);
  });
});

describe('exams rules: ways to solve a clash', () => {
  const a = { ...exam('a', 'MATH 103', '2027-01-10', '09:00'), courseId: 'math' };
  const b = { ...exam('b', 'CSEN 301', '2027-01-10', '09:00'), courseId: 'csen' };
  const finals = new Map([
    ['math', { courseId: 'math', courseCode: 'MATH 103', kind: 'final', date: '2027-02-01', startTime: '09:00', durationMinutes: 180 }],
    ['csen', { courseId: 'csen', courseCode: 'CSEN 301', kind: 'final', date: '2027-02-03', startTime: '09:00', durationMinutes: 180 }],
  ]);

  it('two midterms: back-to-back (4 hours, needs approval) or either midterm on its final day', () => {
    const plans = resolutionPlans({ kind: 'midterm', clashExams: [a, b], finalOf: finals });
    assert.equal(plans.length, 3);
    assert.deepEqual(plans[0].backToBack, ['MATH 103', 'CSEN 301']);
    assert.equal(plans[0].totalMinutes, BACK_TO_BACK_LIMIT.midterm);
    assert.equal(plans[0].needsApproval, true);
    assert.equal(plans[0].valid, true);
    const moveMath = plans.find((p) => p.id === 'math');
    assert.equal(moveMath.moved[0].date, '2027-02-01');
    assert.equal(moveMath.needsApproval, false);
    assert.match(describePlan(moveMath, 'midterm'), /MATH 103 midterm on its final day/);
  });

  it('describes an alternate midterm arranged before it had a time (startTime null) without failing', () => {
    const legacy = {
      backToBack: null,
      moved: [
        { courseCode: 'MATH 103', kind: 'alternate_midterm', date: '2027-02-01', startTime: null },
        { courseCode: 'CSEN 301', kind: 'makeup', date: '2027-02-08', startTime: '09:00' },
      ],
    };
    assert.equal(describePlan(legacy, 'midterm'), 'MATH 103 midterm on its final day (2027-02-01); CSEN 301 final in the make-up week (2027-02-08)');
    const timed = { backToBack: null, moved: [{ courseCode: 'MATH 103', kind: 'alternate_midterm', date: '2027-02-01', startTime: '10:00' }] };
    assert.equal(describePlan(timed, 'midterm'), 'MATH 103 midterm on its final day (2027-02-01) at 10:00-12:00');
  });

  it('refuses back-to-back over the limit, and an alternate midterm on a busy day', () => {
    const long = { ...b, durationMinutes: 150 }; // 120 + 150 > 240
    const busy = [{ courseId: 'other', courseCode: 'PHYS 101', kind: 'final', date: '2027-02-01' }];
    const plans = resolutionPlans({ kind: 'midterm', clashExams: [a, long], finalOf: finals, studentExams: busy });
    assert.match(plans[0].blockers[0], /more than the 4 hours/);
    assert.match(plans.find((p) => p.id === 'math').blockers[0], /PHYS 101 final/);
    assert.equal(plans.find((p) => p.id === 'csen').valid, true);
  });

  it('finals: 6 hours back-to-back, or the make-up with its warnings', () => {
    const fa = { ...a, kind: 'final', durationMinutes: 180 };
    const fb = { ...b, kind: 'final', durationMinutes: 180 };
    const makeups = new Map([['csen', { courseId: 'csen', courseCode: 'CSEN 301', date: '2027-02-15', startTime: '09:00', durationMinutes: 180 }]]);
    const plans = resolutionPlans({
      kind: 'final', clashExams: [fa, fb], makeupOf: makeups,
      requiredBy: new Map([['csen', ['CSEN 401']]]), lastYear: true,
    });
    assert.equal(plans[0].totalMinutes, 360);
    assert.equal(plans[0].valid, true);
    const moveCsen = plans.find((p) => p.id === 'csen');
    assert.equal(moveCsen.valid, true);
    assert.equal(moveCsen.moved[0].kind, 'makeup');
    assert.ok(moveCsen.warnings.some((w) => /prerequisite of CSEN 401/.test(w)));
    assert.ok(moveCsen.warnings.some((w) => /last year/.test(w)));
    assert.match(plans.find((p) => p.id === 'math').blockers[0], /no make-up final/);
  });

  it('three exams at once: no plan keeps all three, and at most two stay back-to-back', () => {
    const c = { ...exam('c', 'PHYS 301', '2027-01-10', '09:00'), courseId: 'phys' };
    const plans = resolutionPlans({ kind: 'midterm', clashExams: [a, b, c], finalOf: finals });
    assert.ok(plans.every((p) => p.moved.length + (p.backToBack?.length ?? 1) <= 3));
    assert.ok(plans.every((p) => !p.backToBack || p.backToBack.length === 2));
    assert.equal(plans.length, 6); // move 1 (3 plans, the other two back-to-back) or move 2 (3 plans)
  });
});
