// Unit tests for the pending-work dashboard rules (req 122). No database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  pendingRequestTypes, buildDashboard, filterRows, STATUSES_BY_TYPE, REQUEST_TYPE_KEYS,
} from '../src/modules/dashboard/dashboard.rules.js';

const hoda = { id: 'a1', fullName: 'Hoda Advisor', gucEmail: 'hoda@guc.edu.eg' };
const karim = { id: 'a2', fullName: 'Karim Advisor', gucEmail: 'karim@guc.edu.eg' };
const row = (studentType, workflowStatus, pending = [], advisor = null) =>
  ({ studentType, workflowStatus, pendingRequestTypes: pending, advisor });

const rows = [
  row('normal', 'Swap Request Open'),
  row('normal', 'Swap Completed'),
  row('normal', 'Swap Completed'),
  row('advising', 'Pending Approval', ['extra_hours'], hoda),
  row('advising', 'Change Request Pending', ['slot_change', 'mandatory_removal'], hoda),
  row('advising', 'Draft', [], karim),
  row('advising', 'Not Started', ['exit_exam']),
];

describe('pendingRequestTypes', () => {
  it('lists the requests waiting on a decision, in a fixed order', () => {
    assert.deepEqual(pendingRequestTypes({
      pendingGraduationPlan: true, extraHours: { decision: 'Pending' }, pendingSlotChange: { status: 'Pending' },
      pendingRemoval: true, pendingExitExam: true,
    }), REQUEST_TYPE_KEYS);
    assert.deepEqual(pendingRequestTypes({ extraHours: { decision: 'Approved' } }), []);
    assert.deepEqual(pendingRequestTypes(), []);
  });
});

describe('buildDashboard (req 122)', () => {
  const dashboard = buildDashboard(rows);

  it('sums up the students and the requests waiting', () => {
    assert.deepEqual(dashboard.summary, { totalStudents: 7, withPendingRequests: 3, pendingRequests: 4 });
  });

  it('groups by student type with every status of that type, even at 0', () => {
    const [normal, advising] = dashboard.byStudentType;
    assert.equal(normal.studentType, 'normal');
    assert.equal(normal.total, 3);
    assert.deepEqual(normal.statuses.map((s) => s.status), STATUSES_BY_TYPE.normal);
    assert.equal(normal.statuses.find((s) => s.status === 'Swap Completed').count, 2);
    assert.equal(normal.statuses.find((s) => s.status === 'Swap Request Open').blockingStep,
      'Waiting for another student to complete the swap');

    assert.equal(advising.total, 4);
    assert.equal(advising.withPendingRequests, 3);
    // Draft, review, change request, approval, settlement and processing states are all listed
    for (const status of ['Draft', 'Ready for Student Review', 'Change Request Pending', 'Pending Approval',
      'Awaiting Payment Choice', 'Deferred to Next Installment', 'Ready to Process', 'Processed']) {
      assert.ok(advising.statuses.some((s) => s.status === status), status);
    }
  });

  it('groups by request type', () => {
    assert.deepEqual(dashboard.byRequestType.map((t) => [t.type, t.count]), [
      ['slot_change', 1], ['mandatory_removal', 1], ['extra_hours', 1], ['exit_exam', 1], ['graduation_plan', 0],
    ]);
    assert.equal(dashboard.byRequestType[0].label, 'Slot-change request');
  });

  it('groups advising students by Advisor, unassigned last', () => {
    assert.deepEqual(dashboard.byAdvisor.map((g) => [g.advisor?.fullName ?? null, g.total, g.withPendingRequests]), [
      ['Hoda Advisor', 2, 2],
      ['Karim Advisor', 1, 0],
      [null, 1, 1],
    ]);
    assert.deepEqual(dashboard.byAdvisor[0].pendingRequests, [
      { type: 'slot_change', count: 1 }, { type: 'mandatory_removal', count: 1 }, { type: 'extra_hours', count: 1 },
    ]);
    assert.deepEqual(dashboard.byAdvisor[1].statuses.map((s) => [s.status, s.count]), [['Draft', 1]]);
  });
});

describe('filterRows', () => {
  it('narrows the student list to the chosen group', () => {
    assert.equal(filterRows(rows, { studentType: 'normal' }).length, 3);
    assert.equal(filterRows(rows, { status: 'Swap Completed' }).length, 2);
    assert.equal(filterRows(rows, { requestType: 'mandatory_removal' }).length, 1);
    assert.equal(filterRows(rows, { advisor: 'a1' }).length, 2);
    assert.equal(filterRows(rows, { advisor: 'none', studentType: 'advising' }).length, 1);
    assert.equal(filterRows(rows, { pendingOnly: true }).length, 3);
    assert.equal(filterRows(rows).length, 7);
  });
});
