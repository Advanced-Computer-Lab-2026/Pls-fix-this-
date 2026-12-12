// Rules tests for the sick leave and temporary cover (Sprint 3): no database
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkReturnDate, checkGroups, respondToOffer, leaveStatusOf, isDueToEnd, buildHandoverSummary, isOnLeaveAdvisorOf,
  suggestGroups, buildReturnSummary,
} from '../src/modules/advisor-leaves/advisor-leaves.rules.js';

const NOW = new Date('2026-12-06T10:00:00+02:00');

test('the return date must be a later day, at most 180 days ahead', () => {
  assert.deepEqual(checkReturnDate('2026-12-07T00:00:00+02:00', NOW), []);
  assert.match(checkReturnDate('2026-12-06T00:00:00+02:00', NOW)[0], /after today/);
  assert.match(checkReturnDate('2026-12-01', NOW)[0], /after today/);
  assert.match(checkReturnDate('2027-12-01', NOW)[0], /at most 180 days/);
  assert.match(checkReturnDate('not a date', NOW)[0], /not a valid date/);
});

test('a leave is awaiting cover until every group has a cover, and ended once ended', () => {
  assert.equal(leaveStatusOf({ groups: [] }), 'awaiting_cover');
  assert.equal(leaveStatusOf({ groups: [{ coverAdvisor: 'a' }, { coverAdvisor: null }] }), 'awaiting_cover');
  assert.equal(leaveStatusOf({ groups: [{ coverAdvisor: 'a' }, { coverAdvisor: 'b' }] }), 'covered');
  assert.equal(leaveStatusOf({ endedAt: NOW, groups: [] }), 'ended');
});

test('the suggested split shares the students out and asks the least busy advisors first', () => {
  const student = (id, academicStanding = 'good_standing', waitingRequests = []) => ({ id, academicStanding, waitingRequests });
  const advisors = [{ id: 'busy', assignedStudentCount: 9 }, { id: 'free', assignedStudentCount: 1 }, { id: 'mid', assignedStudentCount: 4 }, { id: 'mid2', assignedStudentCount: 5 }];
  const students = [student('a'), student('p1', 'probation'), student('b'), student('p2', 'probation')];
  const groups = suggestGroups(students, advisors);
  assert.deepEqual(groups.map((g) => g.candidates), [['free', 'mid2'], ['mid', 'busy']]);
  assert.deepEqual(groups.map((g) => g.students), [['p1', 'a'], ['p2', 'b']]); // one on probation each
  // It passes the checks made when the groups are saved
  const open = students.map((s) => s.id);
  assert.deepEqual(checkGroups({ groups, openStudents: open, available: advisors.map((a) => a.id), advisorId: 'sick' }), []);
  // One advisor free: one group; nobody free, or no students: no suggestion
  assert.equal(suggestGroups(students, advisors.slice(0, 1)).length, 1);
  assert.deepEqual(suggestGroups(students, []), []);
  assert.deepEqual(suggestGroups([], advisors), []);
});

test('the return summary says what changed, what did not, and who needs the advisor', () => {
  const at = (studentId, workflowStatus, waitingRequests = []) => ({ studentId, workflowStatus, waitingRequests });
  const today = (studentId, blockingStep, more = {}) => ({ studentId, fullName: `Student ${studentId}`, academicStanding: 'good_standing', waitingRequests: [], blockingStep, ...more });
  const leave = {
    startDate: '2026-12-01T10:00:00Z',
    endedAt: '2026-12-08T09:00:00Z',
    groups: [
      { coverName: 'Omar', before: [at('1', 'Draft', ['slot_change']), at('2', 'Draft')], after: [at('1', 'Processed', ['exit_exam']), at('2', 'Draft')] },
      { coverName: 'Mona', before: [], after: [at('3', 'Draft')] },
    ],
  };
  const out = buildReturnSummary(leave, [
    today('1', 'None'),
    today('2', 'Advisor must complete the schedule'),
    today('3', 'Advisor or Coordinator must respond to the slot-change request', { waitingRequests: ['slot_change'] }),
  ]);
  assert.equal(out.days, 7);
  assert.deepEqual(out.covers, ['Omar', 'Mona']);
  assert.equal(out.total, 3);
  assert.deepEqual(out.changed, [{
    studentId: '1', fullName: 'Student 1', coverName: 'Omar',
    changes: ['The slot-change request is no longer waiting', 'Schedule: Draft → Processed', 'A new exit-exam request came in'],
  }]);
  assert.deepEqual(out.same.map((s) => s.studentId), ['2']); // 3 has no "before": not known, so not claimed
  assert.deepEqual(out.needs.map((s) => [s.studentId, s.step]), [['3', 'Respond to the slot-change request'], ['2', 'Complete the schedule']]);
  // A coordinator's or student's step is not the advisor's
  assert.deepEqual(buildReturnSummary(leave, [today('1', 'Coordinator must approve or reject the extra-hours request')]).needs, []);
});

test('a leave is due to end once its return date has come', () => {
  assert.equal(isDueToEnd({ expectedReturn: '2026-12-06T00:00:00+02:00' }, NOW), true);
  assert.equal(isDueToEnd({ expectedReturn: '2026-12-07T00:00:00+02:00' }, NOW), false);
  assert.equal(isDueToEnd({ expectedReturn: '2026-12-01', endedAt: NOW }, NOW), false);
});

test('groups: every waiting student in exactly one group, with available candidates', () => {
  const base = { openStudents: ['s1', 's2', 's3'], available: ['a1', 'a2'], advisorId: 'sick' };
  // split into two groups: fine
  assert.deepEqual(checkGroups({ ...base, groups: [{ students: ['s1', 's2'], candidates: ['a1'] }, { students: ['s3'], candidates: ['a2'] }] }), []);
  const problems = (groups) => checkGroups({ ...base, groups }).join(' | ');
  assert.match(problems([{ students: ['s1', 's2'], candidates: ['a1'] }]), /1 student is in no group/);
  assert.match(problems([{ students: ['s1', 's2', 's3'], candidates: ['a1'] }, { students: ['s3'], candidates: ['a2'] }]), /already in Group 1/);
  assert.match(problems([{ students: ['s1', 's2', 's3', 'other'], candidates: ['a1'] }]), /not one of this advisor's students/);
  assert.match(problems([{ students: ['s1', 's2', 's3'], candidates: ['sick'] }]), /cannot cover their own students/);
  assert.match(problems([{ students: ['s1', 's2', 's3'], candidates: ['onLeave'] }]), /not available/);
  assert.match(problems([{ students: ['s1', 's2', 's3'], candidates: [] }]), /needs at least one advisor/);
  // one advisor, one group: not offered two groups, nor one while covering another group of the leave
  assert.match(problems([{ students: ['s1', 's2'], candidates: ['a1'] }, { students: ['s3'], candidates: ['a1', 'a2'] }]), /already offered Group 1/);
  assert.match(checkGroups({ ...base, covering: ['a1'], groups: [{ students: ['s1', 's2', 's3'], candidates: ['a1'] }] }).join(' | '), /already covers another group/);
});

const group = (offers, coverAdvisor = null) => ({ coverAdvisor, offers: offers.map(([advisor, status]) => ({ advisor, status })) });

test('the first to accept covers the group; the other pending offers close', () => {
  const out = respondToOffer(group([['a1', 'pending'], ['a2', 'pending'], ['a3', 'declined']]), 'a2', true, NOW);
  assert.equal(out.coverAdvisor, 'a2');
  assert.deepEqual(out.offers.map((o) => o.status), ['closed', 'accepted', 'declined']);
  assert.equal(out.allDeclined, false);
});

test('after a cover is taken nobody else can accept, and only those asked can answer', () => {
  assert.equal(respondToOffer(group([['a1', 'closed'], ['a2', 'accepted']], 'a2'), 'a1', true).error.status, 409);
  assert.match(respondToOffer(group([['a2', 'accepted']], 'a2'), 'a2', true).error.message, /already cover/);
  assert.equal(respondToOffer(group([['a1', 'pending']]), 'stranger', true).error.status, 403);
  assert.match(respondToOffer(group([['a1', 'declined'], ['a2', 'pending']]), 'a1', true).error.message, /already declined/);
});

test('when the last pending advisor declines, the Coordinator must pick again', () => {
  const first = respondToOffer(group([['a1', 'pending'], ['a2', 'pending']]), 'a1', false, NOW);
  assert.equal(first.allDeclined, false);
  assert.equal(first.coverAdvisor, null);
  const last = respondToOffer(group([['a1', 'declined'], ['a2', 'pending']]), 'a2', false, NOW);
  assert.equal(last.allDeclined, true);
});

test('the handover summary says where the student stands in one line', () => {
  const student = { studentId: '58-1001', fullName: 'Omar Hassan', major: 'CSEN', currentSemester: 5, academicStanding: 'probation' };
  const summary = {
    advisingReasons: ['probation'], allowance: { allowedHours: 23 }, workflowStatus: 'Draft',
    blockingStep: 'Advisor must complete the schedule and mark it Ready for Student Review', bachelorEligibility: { eligible: false },
  };
  const out = buildHandoverSummary(student, summary, ['extra_hours']);
  assert.equal(out.allowedHours, 23);
  assert.deepEqual(out.waitingRequests, ['extra_hours']);
  assert.match(out.text, /Omar Hassan \(58-1001\), CSEN semester 5, on probation/);
  assert.match(out.text, /23 credit hours allowed/);
  assert.match(out.text, /Schedule: Draft \(next: Advisor must complete/);
  assert.match(out.text, /Waiting on a decision: extra-hours request/);
  assert.match(buildHandoverSummary(student, { ...summary, blockingStep: 'None' }, []).text, /Nothing waiting on a decision/);
});

test('the advisor on leave is recognised only while their student is covered for them', () => {
  const sick = { id: 'a1', role: 'advisor' };
  const covered = { advisorHistory: [{ advisor: 'a1', to: new Date() }, { advisor: 'a2', to: null, temporary: true, coverFor: 'a1' }] };
  assert.equal(isOnLeaveAdvisorOf(sick, covered), true);
  assert.equal(isOnLeaveAdvisorOf({ id: 'a3', role: 'advisor' }, covered), false); // another advisor
  assert.equal(isOnLeaveAdvisorOf({ id: 'a1', role: 'student' }, covered), false);
  const back = { advisorHistory: [{ advisor: 'a2', to: new Date(), temporary: true, coverFor: 'a1' }, { advisor: 'a1', to: null }] };
  assert.equal(isOnLeaveAdvisorOf(sick, back), false); // the cover ended: they are the advisor again
});
