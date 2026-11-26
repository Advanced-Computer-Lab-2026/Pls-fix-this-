// API tests for the student's side of settling an approved extra-hours request, run against Timeplex_test:
//   req 88  GET  /api/payments/my-requests             bills to settle (itemized), rejected requests, wallet
//   req 90  POST /api/payments/:id/settlement-choice   pay now or next installment
//   req 91  POST /api/payments/:id/pay-with-wallet      and the card gateway (purpose extra_hours)
//   req 92  next_installment creates a deferred charge and activates the hours, without touching the wallet
//   req 94  GET  /api/payments/:id/receipt              a paid bill's receipt or a deferred one's confirmation (PDF)
//   req 97  the history lists settled bills
// Settling uses transactions, so these tests need Atlas or a local replica set (not a standalone mongod).
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import ExtraHoursRequest from '../src/modules/extra-hours/extra-hours.model.js';
import AcademicTerm from '../src/modules/academicTerms/academicTerms.model.js';
import Course from '../src/modules/courses/courses.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { getActiveExtraHours } from '../src/modules/extra-hours/extra-hours.service.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { DECLINES, declineCheckout, installStripeFake, payCheckout, removeStripeFake } from './helpers/stripeFake.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

// CSEN 801: 3 new hours at 800 EGP; CSEN 802: 2 repeated hours at 1000 EGP → 4,400 EGP in total
const TOTAL = 440_000;

let term;
let course1;
let course2;
let advisor;
let coordinator;
let coordinatorToken;
let stripe; // the fake Stripe client (helpers/stripeFake.js)

const as = (token) => ({
  get: (path) => api().get(path).set('Authorization', `Bearer ${token}`),
  post: (path, body) => api().post(path).set('Authorization', `Bearer ${token}`).send(body),
});

async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  return { user, token: accessToken, http: as(accessToken) };
}

// An extra-hours request for the student, as the Coordinator left it (approved: awaiting payment choice)
function extraHoursRequest(student, decision = 'Approved') {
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
    decision,
    decisionNote: decision === 'Approved' ? 'Approved for graduation' : 'Not eligible this term',
    decidedBy,
    decidedAt: new Date(),
    settlementStatus: decision === 'Approved' ? 'awaiting_payment_choice' : null,
    statusHistory: [{ status: 'Pending' }, { status: decision }],
  });
}

// A student with one approved request; the bill is created by the first read of their payment requests
async function studentWithBill() {
  const student = await advisingStudent();
  const request = await extraHoursRequest(student.user);
  const res = await student.http.get('/api/payments/my-requests');
  assert.equal(res.status, 200, res.text);
  return { ...student, request, bill: res.body.data.bills[0] };
}

const billOf = (bill) => FinancialRecord.findById(bill.id).lean();
// Req 117: the student's notifications of one type, oldest first
const notesOf = (user, type) => Notification.find({ user: user._id, type }).sort({ createdAt: 1, _id: 1 }).lean();
const requestOf = (request) => ExtraHoursRequest.findById(request._id).lean();

describe('Settling an approved extra-hours request (reqs 88, 90, 91, 92, 97)', () => {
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
    const courseFields = { lectureHours: 2, tutorialHours: 2, labHours: 0, courseType: 'core', faculty: 'MET', offeringSeasons: ['Winter'] };
    course1 = await Course.create({ code: 'CSEN 801', name: 'Advanced Software Lab', creditHours: 3, ...courseFields });
    course2 = await Course.create({ code: 'CSEN 802', name: 'Cloud Computing Lab', creditHours: 2, ...courseFields });

    advisor = await createUser('advisor');
    coordinator = await createUser('coordinator');
    coordinatorToken = (await login(coordinator)).accessToken;
  }, VERY_SLOW);

  after(async () => {
    removeStripeFake();
    await dropTestDb();
  }, VERY_SLOW);

  describe('Req 88: payment requests', () => {
    it('lists an approved request with its courses, credit hours, price per hour, subtotals and total', SLOW, async () => {
      const { bill } = await studentWithBill();

      assert.match(bill.reference, /^FIN-\d{6}$/);
      assert.equal(bill.status, 'awaiting_payment_choice');
      assert.equal(bill.term.name, 'Winter 2026/2027');
      assert.equal(bill.creditHours, 5);
      assert.deepEqual(
        bill.items.map(({ courseCode, courseName, creditHours, pricePerHour, subtotal }) => [courseCode, courseName, creditHours, pricePerHour, subtotal]),
        [
          ['CSEN 801', 'Advanced Software Lab', 3, 80_000, 240_000],
          ['CSEN 802', 'Cloud Computing Lab', 2, 100_000, 200_000],
        ]
      );
      assert.equal(bill.totalAmount, TOTAL);
      assert.equal(bill.decisionNote, 'Approved for graduation');
      assert.equal(bill.canPayNow, true);
      assert.equal(bill.canDefer, true);
      assert.equal(bill.installmentLabel, 'Next installment · Winter 2026/2027');
      assert.equal(bill.lastFailure, null);
    });

    it('shows rejected requests read-only, and never another student’s requests', SLOW, async () => {
      const { user, http } = await advisingStudent();
      await extraHoursRequest(user, 'Rejected');
      const other = await advisingStudent();
      await extraHoursRequest(other.user);

      const res = await http.get('/api/payments/my-requests');
      assert.equal(res.status, 200, res.text);
      const { bills, rejected, wallet } = res.body.data;
      assert.deepEqual(bills, []);
      assert.equal(rejected.length, 1);
      assert.equal(rejected[0].decisionNote, 'Not eligible this term');
      assert.equal(rejected[0].requestedHours, 5);
      assert.equal(rejected[0].totalAmount, TOTAL);
      assert.equal(rejected[0].term.name, 'Winter 2026/2027');
      assert.equal(wallet, null);
      // A rejected request has no bill
      assert.equal(await FinancialRecord.countDocuments({ student: user._id }), 0);
    });

    it('is for students only', SLOW, async () => {
      assert.equal((await api().get('/api/payments/my-requests')).status, 401);
      assert.equal((await as(coordinatorToken).get('/api/payments/my-requests')).status, 403);
    });
  });

  describe('Req 90: choosing how to pay', () => {
    it('pay now changes nothing: the bill stays Awaiting Payment Choice and can still be deferred', SLOW, async () => {
      const { http, bill, request } = await studentWithBill();

      const res = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'pay_now' });
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.status, 'awaiting_payment_choice');
      assert.equal(res.body.data.settlementOption, null);

      const stored = await requestOf(request);
      assert.equal(stored.settlementOption, null);
      assert.equal(stored.settlementStatus, 'awaiting_payment_choice');
      assert.equal(stored.statusHistory.length, request.statusHistory.length);

      const deferred = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      assert.equal(deferred.status, 200, deferred.text);
      assert.equal((await billOf(bill)).status, 'deferred');

      // Once deferred, pay now is refused
      const late = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'pay_now' });
      assert.equal(late.status, 409);
    });

    it('rejects an unknown option, and another student’s bill', SLOW, async () => {
      const { http, bill } = await studentWithBill();
      assert.equal((await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'crypto' })).status, 400);

      const other = await advisingStudent();
      const res = await other.http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'pay_now' });
      assertError(res, 403, 'You can only settle your own extra-hours requests');
      assert.equal((await billOf(bill)).status, 'awaiting_payment_choice');
    });
  });

  describe('Req 92: adding the amount to the next installment', () => {
    it('creates an outstanding deferred charge, activates the hours and never touches the wallet', SLOW, async () => {
      const { user, http, bill, request } = await studentWithBill();
      await Wallet.create({ student: user._id, balance: 1_000_000 });

      const res = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      assert.equal(res.status, 200, res.text);
      assert.match(res.body.message, /DEF-\d{6}/);

      const charge = await DeferredCharge.findOne({ financialRecord: bill.id }).lean();
      assert.match(charge.reference, /^DEF-\d{6}$/);
      assert.equal(charge.amount, TOTAL);
      assert.equal(charge.status, 'pending');
      assert.equal(charge.installmentLabel, 'Next installment · Winter 2026/2027');

      const stored = await billOf(bill);
      assert.equal(stored.status, 'deferred');
      assert.equal(stored.settlementOption, 'next_installment');
      const storedRequest = await requestOf(request);
      assert.equal(storedRequest.settlementStatus, 'deferred');
      assert.equal(await getActiveExtraHours(user._id, term._id), 5);

      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 1_000_000);
      assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
      assert.equal(await Payment.countDocuments({ financialRecord: bill.id }), 0);

      // Settled: off the payment requests, into the history
      const requests = await http.get('/api/payments/my-requests');
      assert.deepEqual(requests.body.data.bills, []);
      const history = await http.get('/api/payments/my-history');
      assert.deepEqual(history.body.data.map((row) => row.reference), [bill.reference]);

      const twice = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      assert.equal(twice.status, 409);
      assert.equal(await DeferredCharge.countDocuments({ financialRecord: bill.id }), 1);

      // Req 117: told once, with the charge, its installment and the courses
      const [note, ...more] = await notesOf(user, 'deferred_charge_created');
      assert.deepEqual(more, []);
      assert.equal(note.title, 'Extra hours added to your next installment');
      assert.ok(note.message.includes(charge.reference), note.message);
      assert.ok(note.message.includes('Next installment · Winter 2026/2027'), note.message);
      assert.ok(note.message.includes('CSEN 801, CSEN 802'), note.message);
      assert.equal(await Notification.countDocuments({ user: user._id, type: 'payment_succeeded' }), 0);
    });

    it('is refused once the request is no longer approved', SLOW, async () => {
      const { http, bill, request } = await studentWithBill();
      await ExtraHoursRequest.updateOne({ _id: request._id }, { $set: { decision: 'Cancelled' } });

      const res = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      assertError(res, 409, 'This extra-hours request is no longer approved, so it cannot be settled');
      assert.equal(await DeferredCharge.countDocuments({ financialRecord: bill.id }), 0);
    });
  });

  describe('Req 91: paying now from the wallet', () => {
    it('debits the whole amount, records a paid wallet payment and activates the hours', SLOW, async () => {
      const { user, http, bill, request } = await studentWithBill();
      await Wallet.create({ student: user._id, balance: 500_000 });

      const res = await http.post(`/api/payments/${bill.id}/pay-with-wallet`);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.data.status, 'paid');
      assert.equal(res.body.wallet.balance, 60_000);

      const payment = await Payment.findOne({ financialRecord: bill.id }).lean();
      assert.equal(payment.method, 'wallet');
      assert.equal(payment.purpose, 'extra_hours');
      assert.equal(payment.status, 'paid');
      assert.equal(payment.amount, TOTAL);

      const [entry] = await LedgerEntry.find({ student: user._id }).lean();
      assert.equal(entry.type, 'debit');
      assert.equal(entry.source, 'extra_hours_payment');
      assert.equal(entry.amount, TOTAL);
      assert.equal(entry.balanceAfter, 60_000);
      assert.equal(String(entry.payment), String(payment._id));

      const storedRequest = await requestOf(request);
      assert.equal(storedRequest.settlementOption, 'pay_now');
      assert.equal(storedRequest.settlementStatus, 'paid');
      assert.deepEqual(storedRequest.statusHistory.slice(request.statusHistory.length).map((h) => h.status), ['paid']);
      assert.equal(await getActiveExtraHours(user._id, term._id), 5);

      const twice = await http.post(`/api/payments/${bill.id}/pay-with-wallet`);
      assert.equal(twice.status, 409);
      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 60_000);

      // Req 117: told once (the refused second try sends nothing), with the payment reference
      const [note, ...more] = await notesOf(user, 'payment_succeeded');
      assert.deepEqual(more, []);
      assert.equal(note.title, 'Extra-hours payment received');
      assert.ok(note.message.includes(payment.reference), note.message);
      assert.match(note.message, /from your wallet/);
    });

    it('a balance that does not cover the amount changes nothing, so the student can still defer', SLOW, async () => {
      const { user, http, bill, request } = await studentWithBill();
      await Wallet.create({ student: user._id, balance: 100_000 });

      const res = await http.post(`/api/payments/${bill.id}/pay-with-wallet`);
      assert.equal(res.status, 409);
      assert.match(res.body.message, /less than the amount due/);

      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 100_000);
      assert.equal(await Payment.countDocuments({ financialRecord: bill.id }), 0);
      assert.equal((await billOf(bill)).status, 'awaiting_payment_choice');
      assert.equal((await requestOf(request)).settlementStatus, 'awaiting_payment_choice');
    });

    it('a frozen wallet, or no wallet at all, cannot pay', SLOW, async () => {
      const noWallet = await studentWithBill();
      const res = await noWallet.http.post(`/api/payments/${noWallet.bill.id}/pay-with-wallet`);
      assert.equal(res.status, 409);
      assert.match(res.body.message, /no wallet balance/);

      const frozen = await studentWithBill();
      await Wallet.create({ student: frozen.user._id, balance: 1_000_000, status: 'frozen' });
      const frozenRes = await frozen.http.post(`/api/payments/${frozen.bill.id}/pay-with-wallet`);
      assert.equal(frozenRes.status, 409);
      assert.match(frozenRes.body.message, /frozen/);
    });
  });

  describe('Req 91: paying now by card (Stripe gateway)', () => {
    it('charges the bill total; a declined card is kept as Failed and the paid retry settles the bill', SLOW, async () => {
      const { user, http, bill, request } = await studentWithBill();

      // The browser does not choose the amount of a bill
      assert.equal((await http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id, amount: 100 })).status, 400);

      const opened = await http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id });
      assert.equal(opened.status, 201, opened.text);
      assert.equal(opened.body.checkout.amount, TOTAL);
      // Opening the card page confirms nothing (req 90): only a successful payment does
      assert.equal((await billOf(bill)).status, 'awaiting_payment_choice');

      // Stripe declines the card; its webhook closes the attempt
      await declineCheckout(stripe, opened.body.checkout, 'card_declined');
      assert.equal((await Payment.findOne({ reference: opened.body.checkout.reference }).lean()).status, 'failed');
      assert.equal((await requestOf(request)).settlementStatus, 'failed');
      assert.equal((await billOf(bill)).status, 'awaiting_payment_choice');

      // Req 117: the decline is told with Stripe's reason, and nothing was paid
      const [failedNote] = await notesOf(user, 'payment_failed');
      assert.equal(failedNote.title, 'Card payment failed');
      assert.ok(failedNote.message.includes(opened.body.checkout.reference), failedNote.message);
      assert.ok(failedNote.message.includes(DECLINES.card_declined), failedNote.message);
      assert.deepEqual(await notesOf(user, 'payment_succeeded'), []);

      const listed = (await http.get('/api/payments/my-requests')).body.data.bills[0];
      assert.equal(listed.lastFailure.reason, DECLINES.card_declined);
      assert.equal(listed.canPayNow, true);
      assert.equal(listed.canDefer, true);

      const retry = await http.post('/api/gateway/checkouts', {
        purpose: 'extra_hours',
        financialRecordId: bill.id,
        retryOf: opened.body.checkout.reference,
      });
      assert.equal(retry.status, 201, retry.text);
      assert.equal(retry.body.checkout.attemptNo, 2);

      await payCheckout(stripe, retry.body.checkout);
      const paid = await http.get(`/api/gateway/checkouts/${retry.body.checkout.reference}`);
      assert.equal(paid.status, 200, paid.text);
      assert.equal(paid.body.checkout.status, 'paid');
      assert.equal(paid.body.checkout.transactionRef, retry.body.checkout.sessionId);
      assert.equal(paid.body.wallet, null);

      assert.equal((await billOf(bill)).status, 'paid');
      assert.equal((await requestOf(request)).settlementStatus, 'paid');
      assert.equal(await getActiveExtraHours(user._id, term._id), 5);

      // Req 117: the paid retry is told once, as a card payment
      const paidNotes = await notesOf(user, 'payment_succeeded');
      assert.equal(paidNotes.length, 1);
      assert.ok(paidNotes[0].message.includes(retry.body.checkout.reference), paidNotes[0].message);
      assert.match(paidNotes[0].message, /by card/);
      assert.equal((await notesOf(user, 'payment_failed')).length, 1);
      // A card payment never touches the wallet
      assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
    });

    it('deferring while a card checkout is open cancels it; a late card success is refunded on Stripe', SLOW, async () => {
      const { http, bill } = await studentWithBill();

      const opened = await http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id });
      assert.equal(opened.status, 201, opened.text);

      const deferred = await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });
      assert.equal(deferred.status, 200, deferred.text);
      const checkout = await Payment.findOne({ reference: opened.body.checkout.reference }).lean();
      assert.equal(checkout.status, 'cancelled');

      // The student had already confirmed the card on Stripe: that money goes back
      await payCheckout(stripe, opened.body.checkout);
      const late = await Payment.findOne({ reference: opened.body.checkout.reference }).lean();
      assert.equal(late.status, 'failed');
      assert.match(late.failureReason, /^Refunded: This bill is already deferred/);
      assert.ok(stripe.refundedIntents.has(opened.body.checkout.sessionId));
      assert.equal((await billOf(bill)).status, 'deferred');
      assert.equal(await Payment.countDocuments({ financialRecord: bill.id, status: 'paid' }), 0);
    });

    it('a card success for a bill paid from the wallet meanwhile is refunded, never paid twice', SLOW, async () => {
      const { user, http, bill } = await studentWithBill();
      const opened = await http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id });
      assert.equal(opened.status, 201, opened.text);

      await Wallet.create({ student: user._id, balance: 1_000_000 });
      assert.equal((await http.post(`/api/payments/${bill.id}/pay-with-wallet`)).status, 200);

      await payCheckout(stripe, opened.body.checkout);
      const late = await Payment.findOne({ reference: opened.body.checkout.reference }).lean();
      assert.equal(late.status, 'failed');
      assert.match(late.failureReason, /^Refunded: /);
      assert.ok(stripe.refundedIntents.has(opened.body.checkout.sessionId));
      assert.equal(await Payment.countDocuments({ financialRecord: bill.id, status: 'paid' }), 1);
      assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 1_000_000 - TOTAL);
    });

    it('cannot open a checkout for another student’s bill', SLOW, async () => {
      const { bill } = await studentWithBill();
      const other = await advisingStudent();
      const res = await other.http.post('/api/gateway/checkouts', { purpose: 'extra_hours', financialRecordId: bill.id });
      assertError(res, 403, 'You can only settle your own extra-hours requests');
    });
  });

  describe('Req 94: receipts and deferred-payment confirmations', () => {
    it('a deferred bill has a deferred-payment confirmation (never a receipt), for its student and staff only', SLOW, async () => {
      const { http, bill } = await studentWithBill();

      const early = await http.get(`/api/payments/${bill.id}/receipt`);
      assertError(early, 409, 'A receipt or confirmation is issued once the bill is paid or added to an installment');

      await http.post(`/api/payments/${bill.id}/settlement-choice`, { settlementOption: 'next_installment' });

      const details = (await http.get(`/api/financial-records/${bill.id}`)).body.data;
      assert.deepEqual(details.document, { kind: 'deferral', title: 'Deferred-payment confirmation' });
      assert.equal(details.transactionReference, null);
      assert.match(details.deferredCharge.reference, /^DEF-\d{6}$/);

      const res = await http.get(`/api/payments/${bill.id}/receipt`);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'application/pdf');
      assert.equal(res.headers['content-disposition'], `attachment; filename="deferred-payment-confirmation-${bill.reference}.pdf"`);

      assert.equal((await as(coordinatorToken).get(`/api/payments/${bill.id}/receipt`)).status, 200);

      const other = await advisingStudent();
      assert.equal((await other.http.get(`/api/payments/${bill.id}/receipt`)).status, 403);
    });

    it('a paid bill has a payment receipt with its payment method and transaction reference', SLOW, async () => {
      const { user, http, bill } = await studentWithBill();
      await Wallet.create({ student: user._id, balance: 500_000 });
      await http.post(`/api/payments/${bill.id}/pay-with-wallet`);

      const details = (await http.get(`/api/financial-records/${bill.id}`)).body.data;
      assert.deepEqual(details.document, { kind: 'receipt', title: 'Payment receipt' });
      assert.equal(details.paidPayment.method, 'wallet');
      // A wallet payment's transaction is its wallet entry
      const entry = await LedgerEntry.findOne({ student: user._id, type: 'debit' }).lean();
      assert.equal(details.transactionReference, entry.reference);

      const res = await http.get(`/api/payments/${bill.id}/receipt`);
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-disposition'], `attachment; filename="receipt-${bill.reference}.pdf"`);
    });
  });
});
