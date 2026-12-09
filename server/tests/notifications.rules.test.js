// Unit tests for req 117's notification contract (which student events exist and who each is for)
// and the messages the modules build for them. Pure functions: no database.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STUDENT_NOTIFICATION_TYPES,
  NOTIFICATION_TYPES,
  GENERAL_NOTIFICATION_TYPE,
  isRelevantForStudent,
  isStudentNotificationType,
} from '../src/modules/notifications/notifications.rules.js';
import { settlementNotification, REVERSAL_NOTIFICATION_TYPES } from '../src/modules/payments/payments.rules.js';
import { swapOpenedNotification, swapCompletedNotification } from '../src/modules/swaps/swaps.rules.js';
import { planDecisionNotification } from '../src/modules/graduation_plans/graduation_plans.rules.js';

const normal = { role: 'student', studentType: 'normal' };
const advising = { role: 'student', studentType: 'advising' };

describe('req 117: the student notification types', () => {
  it('cover every event the requirement lists', () => {
    assert.deepEqual(Object.keys(STUDENT_NOTIFICATION_TYPES).sort(), [
      // Sprint 3: a temporary advisor while the advisor is on sick leave, and their return
      'advisor_cover_ended',
      'advisor_cover_started',
      'deferred_charge_cancelled',
      'deferred_charge_created',
      'exit_exam_decision',
      'extra_hours_decision',
      'graduation_plan_decision',
      'payment_failed',
      'payment_succeeded',
      'refund_issued',
      'schedule_processed',
      'schedule_ready_for_review',
      'schedule_reopened',
      'slot_change_decision',
      'swap_completed',
      'swap_opened',
    ]);
  });

  it('the stored types are the student ones plus general and message (advisor chat)', () => {
    assert.equal(NOTIFICATION_TYPES[0], GENERAL_NOTIFICATION_TYPE);
    assert.equal(NOTIFICATION_TYPES[1], 'message');
    assert.deepEqual(NOTIFICATION_TYPES.slice(2), Object.keys(STUDENT_NOTIFICATION_TYPES));
    assert.equal(isStudentNotificationType('message'), false);
    assert.equal(isStudentNotificationType('general'), false);
    assert.equal(isStudentNotificationType('toString'), false); // not fooled by Object's own keys
  });

  it('swaps are for normal students only', () => {
    for (const type of ['swap_opened', 'swap_completed']) {
      assert.equal(isRelevantForStudent(type, normal), true, type);
      assert.equal(isRelevantForStudent(type, advising), false, type);
    }
  });

  it('advising, extra-hours, payment, plan and exit-exam events are for advising students only', () => {
    const advisingOnly = [
      'schedule_ready_for_review', 'slot_change_decision', 'extra_hours_decision', 'payment_succeeded',
      'payment_failed', 'deferred_charge_created', 'refund_issued', 'deferred_charge_cancelled',
      'graduation_plan_decision', 'exit_exam_decision',
    ];
    for (const type of advisingOnly) {
      assert.equal(isRelevantForStudent(type, advising), true, type);
      assert.equal(isRelevantForStudent(type, normal), false, type);
    }
  });

  it('schedule processing and reopening are for both kinds of student', () => {
    for (const type of ['schedule_processed', 'schedule_reopened']) {
      assert.equal(isRelevantForStudent(type, normal), true, type);
      assert.equal(isRelevantForStudent(type, advising), true, type);
    }
  });

  it('never staff, a student without a type, or an unknown event', () => {
    for (const role of ['advisor', 'coordinator', 'administrator']) {
      assert.equal(isRelevantForStudent('schedule_processed', { role, studentType: 'advising' }), false, role);
    }
    assert.equal(isRelevantForStudent('schedule_processed', { role: 'student' }), false);
    assert.equal(isRelevantForStudent('schedule_processed', null), false);
    assert.equal(isRelevantForStudent('general', advising), false);
    assert.equal(isRelevantForStudent('made_up', advising), false);
  });
});

describe('req 117: payment, deferral and reversal messages', () => {
  const details = { amount: 440_000, courses: 'CSEN 801, CSEN 802', reference: 'PAY-000012' };

  it('a paid bill says how it was paid and that the hours are active', () => {
    const wallet = settlementNotification('paid', { ...details, method: 'wallet' });
    assert.equal(wallet.type, 'payment_succeeded');
    assert.equal(wallet.title, 'Extra-hours payment received');
    assert.match(wallet.message, /^4,400\.00 EGP for CSEN 801, CSEN 802 was paid from your wallet \(PAY-000012\)\./);
    assert.match(settlementNotification('paid', { ...details, method: 'gateway' }).message, /was paid by card \(PAY-000012\)/);
  });

  it('a failed card payment gives the reason and says nothing was charged', () => {
    const failed = settlementNotification('failed', { ...details, reason: 'Your card was declined.' });
    assert.equal(failed.type, 'payment_failed');
    assert.match(failed.message, /\(PAY-000012\) failed: Your card was declined\.\. Nothing was charged\./);
    assert.match(settlementNotification('failed', details).message, /failed: the card was declined\./);
  });

  it('a deferral names the installment and the charge, and charges nothing', () => {
    const deferred = settlementNotification('deferred', {
      ...details, reference: 'DEF-000003', installment: 'Next installment · Winter 2026/2027',
    });
    assert.equal(deferred.type, 'deferred_charge_created');
    assert.equal(
      deferred.message,
      '4,400.00 EGP for CSEN 801, CSEN 802 was added to Next installment · Winter 2026/2027 (DEF-000003). Your extra hours are now active. Nothing was charged to your wallet or card.'
    );
  });

  it('each reversal has its own type', () => {
    assert.deepEqual(REVERSAL_NOTIFICATION_TYPES, { refund: 'refund_issued', cancel_deferral: 'deferred_charge_cancelled' });
  });
});

describe('req 117: swap and graduation-plan messages', () => {
  it('a swap never names the other student', () => {
    assert.equal(
      swapOpenedNotification('L1/T3').message,
      'A student in group L1/T3 wants to swap into your group. Open Swap groups to see their schedule and accept it before the swap deadline.'
    );
    assert.equal(swapCompletedNotification('requester', { newGroup: 'L1/T2' }).title, 'Your swap request was completed');
    assert.equal(swapCompletedNotification('completer', { newGroup: 'L1/T3' }).message, 'You are now in group L1/T3.');
    assert.match(
      swapCompletedNotification('completer', { newGroup: 'L1/T3', ownRequestClosed: true }).message,
      /Your own open swap request was closed\.$/
    );
  });

  it('a plan decision carries the Coordinator note', () => {
    const accepted = planDecisionNotification('Accepted', 'Looks good');
    assert.equal(accepted.title, 'Your graduation plan was accepted');
    assert.match(accepted.message, /You can now view it\. Coordinator's note: Looks good$/);
    const rejected = planDecisionNotification('Rejected', '');
    assert.equal(rejected.title, 'Your graduation plan was rejected');
    assert.match(rejected.message, /submit it again\.$/);
  });
});
