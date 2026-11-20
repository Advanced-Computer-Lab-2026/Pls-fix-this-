// API tests for the sandbox card gateway (/api/gateway/checkouts), run against Timeplex_test.
// A wallet top-up is one Payment per attempt (purpose wallet_top_up, method gateway, provider sandbox)
// and, once paid, one credit LedgerEntry (source wallet_top_up) that moves the balance with it.
// Marking a payment paid and crediting the wallet happen in one transaction, so these tests need a
// MongoDB that supports transactions (Atlas, or a local replica set), not a standalone mongod.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, login } from './helpers/authFixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const CHECKOUTS = '/api/gateway/checkouts';

const post = (path, token, body) => {
  const req = api().post(path);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

const openCheckout = (token, body = {}) => post(CHECKOUTS, token, { purpose: 'wallet_top_up', amount: 25000, ...body });
const complete = (token, reference, outcome) => post(`${CHECKOUTS}/${reference}/complete`, token, { outcome });
const cancel = (token, reference) => post(`${CHECKOUTS}/${reference}/cancel`, token);

async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  return { user, token: accessToken };
}

describe('Sandbox gateway: wallet top-up', () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
  }, VERY_SLOW);

  after(async () => {
    await dropTestDb();
  }, VERY_SLOW);

  it('opens a checkout as a pending sandbox payment with a PAY- reference', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const res = await openCheckout(token);

    assert.equal(res.status, 201, res.text);
    const { checkout } = res.body;
    assert.match(checkout.reference, /^PAY-\d{6}$/);
    assert.equal(checkout.purpose, 'wallet_top_up');
    assert.equal(checkout.amount, 25000);
    assert.equal(checkout.currency, 'EGP');
    assert.equal(checkout.status, 'pending');
    assert.equal(checkout.attemptNo, 1);
    assert.equal(checkout.provider, 'sandbox');
    assert.match(checkout.sessionId, /^sbx_cs_[0-9a-f]{24}$/);
    assert.equal(checkout.transactionRef, null);
    assert.equal(checkout.paidAt, null);

    const stored = await Payment.findOne({ reference: checkout.reference }).lean();
    assert.equal(String(stored.student), user.id);
    assert.equal(stored.method, 'gateway');
    assert.equal(stored.financialRecord, undefined);
    // Nothing is credited until the payment is approved
    assert.equal(await Wallet.countDocuments({ student: user._id }), 0);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
  });

  it('an approved checkout is marked paid and credits the wallet with one ledger entry', SLOW, async () => {
    const { user, token } = await advisingStudent();
    await Wallet.create({ student: user._id, balance: 107450 });
    const { checkout } = (await openCheckout(token, { amount: 50000 })).body;

    const res = await complete(token, checkout.reference, 'approved');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'paid');
    assert.match(res.body.checkout.transactionRef, /^sbx_txn_[0-9a-f]{24}$/);
    assert.ok(res.body.checkout.paidAt);
    assert.equal(res.body.wallet.balance, 157450);
    assert.equal(res.body.wallet.currency, 'EGP');
    assert.match(res.body.wallet.ledgerReference, /^WTX-\d{6}$/);

    const wallet = await Wallet.findOne({ student: user._id }).lean();
    assert.equal(wallet.balance, 157450);

    const payment = await Payment.findOne({ reference: checkout.reference }).lean();
    assert.equal(payment.status, 'paid');
    assert.ok(payment.paidAt instanceof Date);

    const entries = await LedgerEntry.find({ student: user._id }).lean();
    assert.equal(entries.length, 1);
    const [entry] = entries;
    assert.equal(entry.type, 'credit');
    assert.equal(entry.source, 'wallet_top_up');
    assert.equal(entry.amount, 50000);
    assert.equal(entry.balanceAfter, 157450);
    assert.equal(String(entry.payment), String(payment._id));
    assert.equal(entry.paymentReference, checkout.reference);
    assert.equal(entry.idempotencyKey, `pay:${payment._id}`);
    assert.equal(entry.reference, res.body.wallet.ledgerReference);

    // The wallet page shows it
    const history = await api().get('/api/wallets/me').set('Authorization', `Bearer ${token}`);
    assert.equal(history.body.balance, 157450);
    assert.equal(history.body.history[0].source, 'wallet_top_up');
    assert.equal(history.body.history[0].paymentReference, checkout.reference);
  });

  it('the first top-up creates the wallet of a student who has none', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const { checkout } = (await openCheckout(token, { amount: 10000 })).body;
    const res = await complete(token, checkout.reference, 'approved');

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.wallet.balance, 10000);
    const wallet = await Wallet.findOne({ student: user._id }).lean();
    assert.equal(wallet.balance, 10000);
    assert.equal(wallet.status, 'active');
  });

  it('approving the same checkout twice credits the wallet once', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const { checkout } = (await openCheckout(token, { amount: 30000 })).body;

    const [first, second] = await Promise.all([
      complete(token, checkout.reference, 'approved'),
      complete(token, checkout.reference, 'approved'),
    ]);
    // Whichever answer lost the race is either told it changed nothing (200) or refused (409)
    assert.ok([first.status, second.status].includes(200), `${first.text} / ${second.text}`);
    for (const res of [first, second]) assert.ok([200, 409].includes(res.status), res.text);

    const again = await complete(token, checkout.reference, 'approved');
    assert.equal(again.status, 200, again.text);
    assert.equal(again.body.checkout.status, 'paid');
    assert.equal(again.body.wallet, null);

    assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 30000);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 1);
  });

  it('a declined card is saved as a failed attempt and moves no money; the retry is attempt 2', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;

    const declined = await complete(token, checkout.reference, 'insufficient_funds');
    assert.equal(declined.status, 200, declined.text);
    assert.equal(declined.body.checkout.status, 'failed');
    assert.equal(declined.body.checkout.failureReason, 'The card has insufficient funds');
    assert.equal(declined.body.checkout.transactionRef, null);
    assert.equal(declined.body.wallet, null);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);

    // A failed attempt cannot be approved afterwards
    assertError(await complete(token, checkout.reference, 'approved'), 409, 'This checkout is already failed');

    const retry = await openCheckout(token, { retryOf: checkout.reference });
    assert.equal(retry.status, 201, retry.text);
    assert.equal(retry.body.checkout.attemptNo, 2);
    assert.notEqual(retry.body.checkout.reference, checkout.reference);

    const paid = await complete(token, retry.body.checkout.reference, 'approved');
    assert.equal(paid.body.wallet.balance, 25000);
    // Both attempts stay on record
    const attempts = await Payment.find({ student: user._id }).sort({ attemptNo: 1 }).lean();
    assert.deepEqual(attempts.map((p) => [p.attemptNo, p.status]), [[1, 'failed'], [2, 'paid']]);
  });

  it('a cancelled checkout is saved as cancelled and can no longer be paid', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;

    const res = await cancel(token, checkout.reference);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'cancelled');
    assert.equal((await cancel(token, checkout.reference)).status, 200);

    assertError(await complete(token, checkout.reference, 'approved'), 409, 'This checkout is already cancelled');
    assert.equal(await Wallet.countDocuments({ student: user._id }), 0);
  });

  it('opening a new checkout closes the one the student left open', SLOW, async () => {
    const { token } = await advisingStudent();
    const first = (await openCheckout(token)).body.checkout;
    const second = (await openCheckout(token)).body.checkout;

    const stored = await Payment.findOne({ reference: first.reference }).lean();
    assert.equal(stored.status, 'cancelled');
    assert.equal(stored.failureReason, 'Checkout abandoned');
    assert.equal((await Payment.findOne({ reference: second.reference }).lean()).status, 'pending');
  });

  it('many students can have paid and pending top-ups at the same time', SLOW, async () => {
    // Top-ups have no bill, so the one-paid and one-pending-per-bill indexes must not apply to them
    const a = await advisingStudent();
    const b = await advisingStudent();
    for (const { token } of [a, b]) {
      for (let i = 0; i < 2; i += 1) {
        const { checkout } = (await openCheckout(token)).body;
        assert.equal((await complete(token, checkout.reference, 'approved')).status, 200);
      }
    }
    assert.equal((await openCheckout(a.token)).status, 201);
    assert.equal((await openCheckout(b.token)).status, 201);
    assert.equal((await Wallet.findOne({ student: a.user._id }).lean()).balance, 50000);
  });

  it('never stores or returns anything about the card, even when the client sends it', SLOW, async () => {
    const { token } = await advisingStudent();
    const card = { number: '4242424242424242', cardNumber: '4242424242424242', name: 'TEST USER', cvv: '123', month: '12', year: '2030' };
    const opened = await openCheckout(token, card);
    assert.equal(opened.status, 201, opened.text);
    const { reference } = opened.body.checkout;
    const done = await post(`${CHECKOUTS}/${reference}/complete`, token, { outcome: 'approved', ...card });
    assert.equal(done.status, 200, done.text);

    const stored = await Payment.collection.findOne({ reference });
    const entry = await LedgerEntry.collection.findOne({ paymentReference: reference });
    for (const doc of [stored, entry, opened.body, done.body]) {
      const text = JSON.stringify(doc);
      assert.ok(!text.includes('4242'), text);
      assert.ok(!text.includes('TEST USER'), text);
      for (const key of allKeys(doc)) assert.ok(!/card|cvv|number/i.test(key), `unexpected key ${key}`);
    }
  });

  it('refuses amounts outside the limits and malformed requests', SLOW, async () => {
    const { token } = await advisingStudent();
    assertError(await openCheckout(token, { amount: 999 }), 400, 'The smallest amount is 10 EGP');
    assertError(await openCheckout(token, { amount: 2000001 }), 400, 'The largest amount is 20,000 EGP');
    assertError(await openCheckout(token, { amount: 100.5 }), 400);
    assertError(await openCheckout(token, { amount: undefined }), 400);
    assertError(await openCheckout(token, { purpose: 'extra_hours' }), 400);

    const { checkout } = (await openCheckout(token)).body;
    assertError(await complete(token, checkout.reference, 'maybe'), 400);
    assertError(await complete(token, 'not-a-reference', 'approved'), 400);
    assertError(await complete(token, 'PAY-999999', 'approved'), 404, 'Checkout not found');
    assertError(await openCheckout(token, { retryOf: checkout.reference }), 409, 'Only a failed or cancelled checkout can be retried');
  });

  it('is only for advising students, each working on their own checkouts', SLOW, async () => {
    assertError(await openCheckout(null), 401);

    const normal = await createUser('student');
    assertError(await openCheckout((await login(normal)).accessToken), 403, 'Only advising students have a wallet');

    for (const role of ['advisor', 'coordinator', 'administrator']) {
      const staff = await createUser(role);
      assertError(await openCheckout((await login(staff)).accessToken), 403, 'Forbidden');
    }

    const owner = await advisingStudent();
    const other = await advisingStudent();
    const { checkout } = (await openCheckout(owner.token)).body;
    assertError(await complete(other.token, checkout.reference, 'approved'), 404, 'Checkout not found');
    assertError(await cancel(other.token, checkout.reference), 404, 'Checkout not found');
    assert.equal((await Payment.findOne({ reference: checkout.reference }).lean()).status, 'pending');
  });

  it('a frozen wallet cannot be topped up', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;
    await Wallet.create({ student: user._id, balance: 5000, status: 'frozen' });

    assertError(await openCheckout(token), 409, 'A frozen wallet cannot be topped up');
    assertError(await complete(token, checkout.reference, 'approved'), 409, 'A frozen wallet cannot be topped up');
    assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 5000);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
  });
});
