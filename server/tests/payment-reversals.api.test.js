// API tests for req 102, run against Timeplex_test: a Coordinator or an Administrator refunds a paid
// extra-hours bill to the student's wallet, or cancels an unpaid deferred charge. Either one cancels the
// extra-hours request (its hours stop counting), takes its courses out of the student's unprocessed
// schedule (Team 4) and keeps the reversal in the bill's and the request's history.
//   POST /api/financial-records/:id/refund           { reason }
//   POST /api/financial-records/:id/cancel-deferral  { reason }
// Reversals use transactions, so these tests need Atlas or a local replica set (not a standalone mongod).
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { Schedule } from '../src/modules/schedules/schedules.model.js';
import { ScheduleCourse } from '../src/modules/advisingSchedules/advisingSchedules.model.js';
import { getActiveExtraHours, getApprovedExtraHours } from '../src/modules/extra-hours/extra-hours.service.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { installStripeFake, payCheckout, removeStripeFake } from './helpers/stripeFake.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

// CSEN 801: 3 new hours at 800 EGP; CSEN 802: 2 repeated hours at 1000 EGP → 4,400 EGP (piasters)
const TOTAL = 440_000;
const REASON = 'Course cancelled by the faculty';

let term;
let course1;
let course2;
let otherCourse;
let advisor;
let coordinator;
let staff; // { coordinator, administrator, advisor } http clients
let stripe; // the fake Stripe client (helpers/stripeFake.js)

const as = (token) => ({
  get: (path) => api().get(path).set('Authorization', `Bearer ${token}`),
  post: (path, body) => api().post(path).set('Authorization', `Bearer ${token}`).send(body),
});

async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  return { user, http: as(accessToken) };
}

function approvedRequest(student) {
  const decidedBy = { userId: coordinator._id, name: 'Coordinator', email: coordinator.gucEmail, role: 'coordinator' };
  return ExtraHoursRequest.create({
    student: student._id,
    requestedBy: advisor._id,
    term: term._id,
    courses: [
      { course: course1._id, courseCode: 'CSEN 801', courseName: 'Advanced Software Lab', creditHours: 3, isRepeated: false },
      { course: course2._id, courseCode: 'CSEN 802', courseName: 'Cloud Computing Lab', creditHours: 2, isRepeated: true },
    ],
    eligibilitySnapshot: { academicStanding: 'good_standing', standardAllowance: 28, graduatingWithinYear: true },
    decision: 'Approved',
    decisionNote: 'Approved',
    decidedBy,
    decidedAt: new Date(),
    settlementStatus: 'awaiting_payment_choice',
    statusHistory: [{ status: 'Pending' }, { status: 'Approved' }],
  });
}

// A student whose approved request is settled: 'wallet', 'card' or 'deferred'
async function settledStudent(how) {
  const student = await advisingStudent();
  const request = await approvedRequest(student.user);
  const bill = (await student.http.get('/api/payments/my-requests')).body.data.bills[0];

  if (how === 'wallet') {
    await Wallet.create({ student: student.user._id, balance: 500_000 });
    const res = await student.http.post(`/api/payments/${bill.id}/pay-with-wallet`);
    assert.equal(res.status, 200, res.text);
  } else if (how === 'card') {
    const opened = await student.http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id });
    assert.equal(opened.status, 201, opened.text);
    // Stripe charged the card; its webhook pays the bill
    await payCheckout(stripe, opened.body.checkout);
    const paid = await Payment.findOne({ reference: opened.body.checkout.reference }).lean();
    assert.equal(paid.status, 'paid');
  } else {
    const res = await student.http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
    assert.equal(res.status, 200, res.text);
  }
  return { ...student, request, bill };
}

const refund = (http, bill, body = { reason: REASON }) => http.post(`/api/financial-records/${bill.id}/refund`, body);
const cancelDeferral = (http, bill, body = { reason: REASON }) => http.post(`/api/financial-records/${bill.id}/cancel-deferral`, body);
const requestOf = (request) => ExtraHoursRequest.findById(request._id).lean();

describe('Req 102: refunding a paid extra-hours charge or cancelling an unpaid deferred charge', () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
    stripe = installStripeFake();

    term = await AcademicTerm.create({
      academicYear: '2026/2027',
      season: 'Winter',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-01-31'),
      teachingStartDate: new Date('2026-09-15'),
      teachingEndDate: new Date('2026-12-31'),
      registrationStartDate: new Date('2026-09-01'),
      registrationEndDate: new Date('2026-09-14'),
      advisingDeadline: new Date('2026-09-20'),
      swapDeadline: new Date('2026-09-25'),
    });
    const fields = { lectureHours: 2, tutorialHours: 2, labHours: 0, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'] };
    course1 = await Course.create({ code: 'CSEN 801', name: 'Advanced Software Lab', creditHours: 3, ...fields });
    course2 = await Course.create({ code: 'CSEN 802', name: 'Cloud Computing Lab', creditHours: 2, ...fields });
    otherCourse = await Course.create({ code: 'CSEN 803', name: 'Computer Vision', creditHours: 4, ...fields });

    advisor = await createUser('advisor');
    coordinator = await createUser('coordinator');
    const administrator = await createUser('administrator');
    staff = {
      coordinator: as((await login(coordinator)).accessToken),
      administrator: as((await login(administrator)).accessToken),
      advisor: as((await login(advisor)).accessToken),
    };
  }, VERY_SLOW);

  after(async () => {
    removeStripeFake();
    await dropTestDb();
  }, VERY_SLOW);

  describe('refunding a paid charge', () => {
    it('credits the wallet once, cancels the request, removes its hours and tells the student', SLOW, async () => {
      const { user, request, bill } = await settledStudent('wallet');
      assert.equal(await getActiveExtraHours(user._id, term._id), 5);
      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 500_000 - TOTAL);

      const res = await refund(staff.coordinator, bill);
      assert.equal(res.status, 200, res.text);
      assert.match(res.body.message, /RFD-\d{6}/);
      assert.equal(res.body.data.status, 'refunded');
      assert.equal(res.body.wallet.balance, 500_000);

      // The refund is on the payment and in the wallet's ledger
      const payment = await Payment.findOne({ financialRecord: bill.id }).lean();
      assert.match(payment.refund.reference, /^RFD-\d{6}$/);
      assert.equal(payment.refund.amount, TOTAL);
      assert.equal(payment.refund.reason, REASON);
      assert.equal(payment.refund.processedBy.role, 'coordinator');
      const credit = await LedgerEntry.findOne({ student: user._id, source: 'refund' }).lean();
      assert.equal(credit.type, 'credit');
      assert.equal(credit.amount, TOTAL);
      assert.equal(credit.refundReference, payment.refund.reference);
      assert.equal(payment.refund.ledgerReference, credit.reference);

      // The request is cancelled and its hours no longer count
      const stored = await requestOf(request);
      assert.equal(stored.decision, 'Cancelled');
      assert.equal(stored.settlementStatus, 'refunded');
      assert.deepEqual(stored.statusHistory.slice(-2).map((h) => h.status), ['Cancelled', 'refunded']);
      assert.match(stored.statusHistory.at(-1).note, new RegExp(REASON));
      assert.equal(await getActiveExtraHours(user._id, term._id), 0);
      assert.equal(await getApprovedExtraHours(user._id, term._id), 0);

      // The bill keeps the reversal in its history
      const record = await FinancialRecord.findById(bill.id).lean();
      assert.deepEqual([record.statusHistory.at(-1).from, record.statusHistory.at(-1).to], ['paid', 'refunded']);

      const notice = await Notification.findOne({ user: user._id, title: 'Extra-hours payment refunded' }).lean();
      assert.match(notice.message, new RegExp(payment.refund.reference));
      assert.equal(notice.type, 'refund_issued'); // req 117

      // Never twice
      const twice = await refund(staff.administrator, bill);
      assertError(twice, 409, 'This payment was already refunded');
      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 500_000);
      assert.equal(await LedgerEntry.countDocuments({ student: user._id, source: 'refund' }), 1);
    });

    it('a card payment is refunded to a wallet created for the student', SLOW, async () => {
      const { user, bill } = await settledStudent('card');
      assert.equal(await Wallet.countDocuments({ student: user._id }), 0);

      const res = await refund(staff.administrator, bill);
      assert.equal(res.status, 200, res.text);
      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, TOTAL);
    });

    it('cannot refund a bill that was deferred, not paid', SLOW, async () => {
      const { bill } = await settledStudent('deferred');
      assertError(await refund(staff.coordinator, bill), 409, 'Only a paid bill can be refunded (this one is deferred)');
    });
  });

  describe('cancelling an unpaid deferred charge', () => {
    it('removes it from the installment without crediting the wallet, and cancels the request', SLOW, async () => {
      const { user, request, bill } = await settledStudent('deferred');
      assert.equal(await getActiveExtraHours(user._id, term._id), 5);

      const res = await cancelDeferral(staff.coordinator, bill);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.status, 'deferred_cancelled');

      const charge = await DeferredCharge.findOne({ financialRecord: bill.id }).lean();
      assert.equal(charge.status, 'cancelled');
      assert.equal(charge.cancelled.reason, REASON);
      assert.equal(charge.cancelled.by.role, 'coordinator');

      const stored = await requestOf(request);
      assert.equal(stored.decision, 'Cancelled');
      assert.equal(stored.settlementStatus, 'deferred_cancelled');
      assert.equal(await getActiveExtraHours(user._id, term._id), 0);

      // Nothing was paid, so nothing goes to the wallet
      assert.equal(await Wallet.countDocuments({ student: user._id }), 0);
      assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
      assert.ok(await Notification.exists({ user: user._id, title: 'Deferred charge cancelled', type: 'deferred_charge_cancelled' }));

      assertError(await cancelDeferral(staff.coordinator, bill), 409, 'This deferred charge was already cancelled');
    });

    it('cannot cancel a charge already billed to the installment, nor a paid bill', SLOW, async () => {
      const deferred = await settledStudent('deferred');
      await DeferredCharge.updateOne({ financialRecord: deferred.bill.id }, { $set: { status: 'billed' } });
      assertError(
        await cancelDeferral(staff.coordinator, deferred.bill),
        409,
        'This deferred charge was already billed to the installment, so it can no longer be cancelled'
      );
      assert.equal((await requestOf(deferred.request)).decision, 'Approved');

      const paid = await settledStudent('wallet');
      assertError(await cancelDeferral(staff.coordinator, paid.bill), 409, "Only a deferred bill's charge can be cancelled (this one is paid)");
    });
  });

  describe('the schedule (Team 4)', () => {
    it('takes the request’s courses out of the unprocessed schedule and leaves the others', SLOW, async () => {
      const { user, bill } = await settledStudent('deferred');
      const schedule = await Schedule.create({ student: user._id, termId: term._id, studentType: 'advising', status: 'Draft' });
      const offering = () => new mongoose.Types.ObjectId();
      await ScheduleCourse.create([
        { scheduleId: schedule._id, course: course1._id, offering: offering() },
        { scheduleId: schedule._id, course: otherCourse._id, offering: offering() },
      ]);

      const res = await cancelDeferral(staff.coordinator, bill);
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body.schedule, { removed: ['CSEN 801'], failed: [] });

      const left = await ScheduleCourse.find({ scheduleId: schedule._id }).lean();
      assert.deepEqual(left.map((row) => String(row.course)), [String(otherCourse._id)]);
    });
  });

  describe('who may do it', () => {
    it('is for Coordinators and Administrators only, and needs a reason', SLOW, async () => {
      const { http, bill } = await settledStudent('wallet');
      assert.equal((await refund(http, bill)).status, 403);
      assert.equal((await refund(staff.advisor, bill)).status, 403);
      assert.equal((await refund(staff.coordinator, bill, {})).status, 400);
      assert.equal((await refund(staff.coordinator, bill, { reason: ' ' })).status, 400);
      assert.equal((await FinancialRecord.findById(bill.id).lean()).status, 'paid');
    });
  });
});
