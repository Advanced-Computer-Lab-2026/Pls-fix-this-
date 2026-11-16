// Unit tests for the advising-deadline reminder rules (req 121). No database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  reminderDue, daysLeft, isOpenStatus, advisorReminder, coordinatorReminder, formatDeadline,
} from '../src/modules/deadline-reminders/deadline-reminders.rules.js';

const HOUR = 60 * 60 * 1000;
const now = new Date('2026-11-15T10:00:00Z');
const after = (hours) => new Date(now.getTime() + hours * HOUR);

describe('daysLeft', () => {
  it('counts whole days, rounded up', () => {
    assert.equal(daysLeft(after(1), now), 1);
    assert.equal(daysLeft(after(24), now), 1);
    assert.equal(daysLeft(after(25), now), 2);
    assert.equal(daysLeft(after(-1), now), 0);
  });
});

describe('reminderDue', () => {
  it('sends the 3-day reminder when 3 days or less are left, then the 1-day one', () => {
    assert.equal(reminderDue(after(24 * 5), now), null); // too early
    assert.equal(reminderDue(after(24 * 3), now), 3);
    assert.equal(reminderDue(after(30), now), 3);
    assert.equal(reminderDue(after(20), now), 1);
  });

  it('sends each reminder once, and skips a 3-day reminder that is too late', () => {
    assert.equal(reminderDue(after(48), now, [3]), null);
    assert.equal(reminderDue(after(20), now, [3]), 1);
    assert.equal(reminderDue(after(20), now, [3, 1]), null);
    // The job missed the 3-day reminder: with 1 day left only the 1-day reminder goes out
    assert.equal(reminderDue(after(20), now, []), 1);
  });

  it('sends nothing once the deadline has passed', () => {
    assert.equal(reminderDue(after(-2), now), null);
  });
});

describe('isOpenStatus', () => {
  it('counts every advising status as open until the schedule is processed', () => {
    for (const status of ['Not Started', 'Draft', 'Ready for Student Review', 'Change Request Pending',
      'Pending Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Ready to Process', 'Reopened']) {
      assert.equal(isOpenStatus(status), true, status);
    }
    assert.equal(isOpenStatus('Processed'), false);
  });
});

describe('reminder messages', () => {
  const deadline = new Date('2026-11-18T21:59:00Z'); // 23:59 in Cairo
  const students = [
    { studentId: '58-1001', workflowStatus: 'Draft' },
    { studentId: '58-1002', workflowStatus: 'Not Started' },
    { studentId: '58-1003', workflowStatus: 'Draft' },
  ];

  it('shows the deadline in Cairo time', () => {
    assert.equal(formatDeadline(deadline), 'Wednesday, 18 November 2026 at 23:59');
  });

  it('lists an Advisor\'s open schedules', () => {
    const { title, message } = advisorReminder({ termName: 'Winter 2026/2027', deadline, days: 3, students });
    assert.equal(title, 'Advising deadline in 3 days');
    assert.equal(message, 'The Winter 2026/2027 advising deadline is in 3 days (Wednesday, 18 November 2026 at 23:59). ' +
      '3 schedules of your advising students are still open: 58-1001 (Draft), 58-1002 (Not Started), 58-1003 (Draft).');
  });

  it('shortens a long list', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ studentId: `58-${2000 + i}`, workflowStatus: 'Draft' }));
    assert.match(advisorReminder({ termName: 'T', deadline, days: 1, students: many }).message, /58-2009 \(Draft\) and 2 more\.$/);
  });

  it('gives a Coordinator the overall count by status', () => {
    const { title, message } = coordinatorReminder({ termName: 'Winter 2026/2027', deadline, days: 1, students, advisorCount: 2 });
    assert.equal(title, 'Advising deadline tomorrow');
    assert.equal(message, 'The Winter 2026/2027 advising deadline is tomorrow (Wednesday, 18 November 2026 at 23:59). ' +
      '3 advising schedules are still open across 2 Advisors (Draft: 2, Not Started: 1).');
  });
});
