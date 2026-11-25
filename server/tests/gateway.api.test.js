// API tests for the card gateway (/api/gateway) on the Stripe sandbox, run against Timeplex_test.
// Stripe itself is replaced by a fake client (helpers/stripeFake.js), but webhooks are signed and
// verified with the real Stripe SDK.
// A wallet top-up is one Payment per checkout (purpose wallet_top_up, method gateway, provider stripe)
// and, once Stripe's webhook confirms it, one credit LedgerEntry (source wallet_top_up) that moves the
// balance with it. Marking a payment paid and crediting the wallet happen in one transaction, so these
// tests need a MongoDB that supports transactions (Atlas, or a local replica set), not a standalone mongod.
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import GatewayCustomer from '../src/modules/gateway/gatewayCustomer.model.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, login, withEnv } from './helpers/authFixtures.js';
import {
  WEBHOOK,
  declined,
  installFakeStripe,
  payCheckout,
  sendWebhook,
  stripeEvent,
  succeeded,
  uninstallFakeStripe,
} from './helpers/stripeFake.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const CHECKOUTS = '/api/gateway/checkouts';

let stripe;

const post = (path, token, body) => {
  const req = api().post(path);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

const openCheckout = (token, body = {}) => post(CHECKOUTS, token, { purpose: 'wallet_top_up', amount: 25000, ...body });
const getCheckout = (token, reference) => api().get(`${CHECKOUTS}/${reference}`).set('Authorization', `Bearer ${token}`);
const cancel = (token, reference) => post(`${CHECKOUTS}/${reference}/cancel`, token);

async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  return { user, token: accessToken };
}

// An advising student with one open top-up checkout
async function openedTopUp(amount = 25000) {
  const student = await advisingStudent();
  const res = await openCheckout(student.token, { amount });
  assert.equal(res.status, 201, res.text);
  return { ...student, checkout: res.body.checkout, clientSecret: res.body.clientSecret };
}

const savedCards = (token) => api().get('/api/gateway/cards').set('Authorization', `Bearer ${token}`);

const paymentOf = (checkout) => Payment.findOne({ reference: checkout.reference }).lean();
const walletOf = (user) => Wallet.findOne({ student: user._id }).lean();
const entriesOf = (user) => LedgerEntry.countDocuments({ student: user._id });

describe('Card gateway (Stripe sandbox): wallet top-up', () => {
  before(async () => {
    stripe = installFakeStripe();
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
  }, VERY_SLOW);

  after(async () => {
    uninstallFakeStripe();
    await dropTestDb();
  }, VERY_SLOW);

  it('opens a checkout: a pending payment and a PaymentIntent for the same amount in EGP', SLOW, async () => {
    const { user, checkout, clientSecret } = await openedTopUp();

    assert.match(checkout.reference, /^PAY-\d+$/);
    assert.equal(checkout.status, 'pending');
    assert.equal(checkout.amount, 25000);
    assert.equal(checkout.provider, 'stripe');
    assert.match(checkout.sessionId, /^pi_/);
    assert.equal(clientSecret, `${checkout.sessionId}_secret_fake`);

    const call = stripe.createCalls.at(-1);
    assert.equal(call.params.amount, 25000);
    assert.equal(call.params.currency, 'egp');
    assert.deepEqual(call.params.automatic_payment_methods, { enabled: true });
    assert.equal(call.params.metadata.purpose, 'wallet_top_up');
    assert.equal(call.params.metadata.studentId, String(user._id));
    assert.equal(call.params.metadata.paymentReference, checkout.reference);
    // A retried request can never open a second intent for the same payment
    assert.match(call.options.idempotencyKey, /^checkout:/);

    const saved = await paymentOf(checkout);
    assert.equal(saved.method, 'gateway');
    assert.equal(saved.purpose, 'wallet_top_up');
    assert.equal(saved.gateway.sessionId, checkout.sessionId);
    // Nothing is credited before Stripe confirms the payment
    assert.equal(await walletOf(user), null);
  });

  it('the succeeded webhook marks it paid and credits the wallet with one ledger entry', SLOW, async () => {
    const { user, token, checkout } = await openedTopUp();
    await Wallet.create({ student: user._id, balance: 10000 });

    const res = await sendWebhook(stripeEvent('payment_intent.succeeded', succeeded(stripe, checkout.sessionId)));
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { received: true });

    const payment = await paymentOf(checkout);
    assert.equal(payment.status, 'paid');
    assert.ok(payment.paidAt);
    assert.equal(payment.gateway.transactionRef, checkout.sessionId);

    assert.equal((await walletOf(user)).balance, 35000);
    const entries = await LedgerEntry.find({ student: user._id }).lean();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].type, 'credit');
    assert.equal(entries[0].source, 'wallet_top_up');
    assert.equal(entries[0].amount, 25000);
    assert.equal(entries[0].balanceAfter, 35000);
    assert.equal(String(entries[0].payment), String(payment._id));

    // The card page polls this to show the receipt
    const shown = await getCheckout(token, checkout.reference);
    assert.equal(shown.status, 200, shown.text);
    assert.equal(shown.body.checkout.status, 'paid');
    assert.equal(shown.body.wallet.balance, 35000);
    assert.equal(shown.body.wallet.ledgerReference, entries[0].reference);
  });

  it('the first top-up creates the wallet of a student who has none', SLOW, async () => {
    const { user, checkout } = await openedTopUp(5000);
    await payCheckout(stripe, checkout);
    const wallet = await walletOf(user);
    assert.equal(wallet.balance, 5000);
    assert.equal(wallet.status, 'active');
  });

  it('the same event delivered twice, or two events for one intent, credit the wallet once', SLOW, async () => {
    const { user, checkout } = await openedTopUp();
    const event = stripeEvent('payment_intent.succeeded', succeeded(stripe, checkout.sessionId));

    assert.equal((await sendWebhook(event)).status, 200);
    assert.equal((await sendWebhook(event)).status, 200);
    // At the same time, too
    const [a, b] = await Promise.all([
      sendWebhook(stripeEvent('payment_intent.succeeded', succeeded(stripe, checkout.sessionId))),
      sendWebhook(stripeEvent('payment_intent.succeeded', succeeded(stripe, checkout.sessionId))),
    ]);
    assert.equal(a.status, 200, a.text);
    assert.equal(b.status, 200, b.text);

    assert.equal((await walletOf(user)).balance, 25000);
    assert.equal(await entriesOf(user), 1);
  });

  it('a declined card marks the attempt failed and moves no money; a later success still pays it', SLOW, async () => {
    const { user, token, checkout } = await openedTopUp();

    const res = await sendWebhook(stripeEvent('payment_intent.payment_failed', declined(stripe, checkout.sessionId, 'Your card was declined.')));
    assert.equal(res.status, 200, res.text);
    const failed = await paymentOf(checkout);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.failureReason, 'Your card was declined.');
    assert.equal(await walletOf(user), null);
    assert.equal(await entriesOf(user), 0);

    // The student tried another card on the same Stripe form
    await payCheckout(stripe, checkout);
    const paid = (await getCheckout(token, checkout.reference)).body.checkout;
    assert.equal(paid.status, 'paid');
    assert.equal(paid.failureReason, null);
    assert.equal((await walletOf(user)).balance, 25000);
    assert.equal(await entriesOf(user), 1);
  });

  it('a late failure event never undoes a payment', SLOW, async () => {
    const { user, checkout } = await openedTopUp();
    await payCheckout(stripe, checkout);
    await sendWebhook(stripeEvent('payment_intent.payment_failed', declined(stripe, checkout.sessionId)));
    assert.equal((await paymentOf(checkout)).status, 'paid');
    assert.equal((await walletOf(user)).balance, 25000);
  });

  it('cancelling closes the checkout and its intent; Stripe’s word still wins if it was paid', SLOW, async () => {
    const { user, token, checkout } = await openedTopUp();

    const res = await cancel(token, checkout.reference);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'cancelled');
    assert.ok(stripe.cancelled.includes(checkout.sessionId));

    // The card had already been charged when the student closed the page
    await payCheckout(stripe, checkout);
    assert.equal((await paymentOf(checkout)).status, 'paid');
    assert.equal((await walletOf(user)).balance, 25000);
  });

  it('opening a new checkout closes the one the student left open, here and on Stripe', SLOW, async () => {
    const { token, checkout: first } = await openedTopUp();
    const second = (await openCheckout(token)).body.checkout;

    assert.equal((await paymentOf(first)).status, 'cancelled');
    assert.equal((await paymentOf(second)).status, 'pending');
    assert.ok(stripe.cancelled.includes(first.sessionId));
  });

  it('many students can have paid and pending top-ups at the same time', SLOW, async () => {
    const opened = await Promise.all([openedTopUp(), openedTopUp(), openedTopUp()]);
    await payCheckout(stripe, opened[0].checkout);
    await payCheckout(stripe, opened[1].checkout);
    assert.equal((await paymentOf(opened[0].checkout)).status, 'paid');
    assert.equal((await paymentOf(opened[1].checkout)).status, 'paid');
    assert.equal((await paymentOf(opened[2].checkout)).status, 'pending');
  });

  it('never applies an intent whose amount or currency differs from the payment', SLOW, async () => {
    const { user, checkout } = await openedTopUp();
    const wrongAmount = succeeded(stripe, checkout.sessionId, { amount: 2_000_000 });
    const wrongCurrency = succeeded(stripe, checkout.sessionId, { currency: 'usd' });

    assert.equal((await sendWebhook(stripeEvent('payment_intent.succeeded', wrongAmount))).status, 200);
    assert.equal((await sendWebhook(stripeEvent('payment_intent.succeeded', wrongCurrency))).status, 200);
    assert.equal((await paymentOf(checkout)).status, 'pending');
    assert.equal(await walletOf(user), null);
  });

  it('ignores intents that are not ours and event types it does not use', SLOW, async () => {
    const stranger = { id: 'pi_not_ours', object: 'payment_intent', amount: 25000, currency: 'egp', status: 'succeeded' };
    assert.equal((await sendWebhook(stripeEvent('payment_intent.succeeded', stranger))).status, 200);
    assert.equal((await sendWebhook(stripeEvent('charge.refunded', { id: 'ch_1' }))).status, 200);
  });

  it('refuses a webhook with a bad, missing or foreign signature, and changes nothing', SLOW, async () => {
    const { user, checkout } = await openedTopUp();
    const event = stripeEvent('payment_intent.succeeded', succeeded(stripe, checkout.sessionId));

    assertError(await sendWebhook(event, { signature: 't=1,v1=deadbeef' }), 400, 'Invalid Stripe signature');
    assertError(await api().post(WEBHOOK).set('Content-Type', 'application/json').send(JSON.stringify(event)), 400, 'Invalid Stripe signature');
    // Signed with another secret
    await withEnv('STRIPE_WEBHOOK_SECRET', 'whsec_someone_else', async () => {
      assertError(await sendWebhook(event), 400, 'Invalid Stripe signature');
    });

    assert.equal((await paymentOf(checkout)).status, 'pending');
    assert.equal(await walletOf(user), null);
  });

  it('refuses amounts outside the limits and malformed requests, before reaching Stripe', SLOW, async () => {
    const { token } = await advisingStudent();
    const calls = stripe.createCalls.length;

    assertError(await openCheckout(token, { amount: 4999 }), 400, 'The smallest amount is 50 EGP');
    assertError(await openCheckout(token, { amount: 2_000_001 }), 400, 'The largest amount is 20,000 EGP');
    assertError(await openCheckout(token, { amount: 100.5 }), 400);
    assertError(await openCheckout(token, { amount: undefined }), 400);
    assertError(await openCheckout(token, { purpose: 'tuition' }), 400);
    assertError(await getCheckout(token, 'not-a-reference'), 400);
    assert.equal(stripe.createCalls.length, calls);
  });

  it('a Stripe error closes the attempt as failed and answers cleanly, without Stripe’s details', SLOW, async () => {
    const { user, token } = await advisingStudent();

    stripe.failNextCreate = Object.assign(new Error('Amount must convert to at least 50 cents.'), {
      type: 'StripeInvalidRequestError',
      code: 'amount_too_small',
    });
    assertError(await openCheckout(token), 400, 'This amount is too small for a card payment');

    stripe.failNextCreate = Object.assign(new Error('Invalid API Key provided: sk_test_****'), {
      type: 'StripeAuthenticationError',
    });
    const res = await openCheckout(token);
    assertError(res, 502, 'The payment provider could not open the checkout. Please try again.');
    assert.doesNotMatch(res.text, /sk_test/);

    const attempts = await Payment.find({ student: user._id }).lean();
    assert.equal(attempts.length, 2);
    assert.ok(attempts.every((p) => p.status === 'failed'));
  });

  it('answers 503 when Stripe is not configured', SLOW, async () => {
    const { token } = await advisingStudent();
    uninstallFakeStripe();
    try {
      await withEnv('STRIPE_SECRET_KEY', '', async () => {
        assertError(await openCheckout(token), 503, 'Card payments are not configured on this server');
      });
      await withEnv('STRIPE_SECRET_KEY', 'sk_live_not_allowed', async () => {
        assertError(await openCheckout(token), 503, 'Only Stripe sandbox (sk_test_) keys are allowed');
      });
    } finally {
      stripe = installFakeStripe();
    }
  });

  it('never returns card data or secrets: only the checkout and its client secret', SLOW, async () => {
    const { token } = await advisingStudent();
    const res = await openCheckout(token, { card: { number: '4242424242424242', cvv: '123' } });
    assert.equal(res.status, 201, res.text);
    const keys = allKeys(res.body);
    for (const forbidden of ['card', 'number', 'cvv', 'student', '_id']) assert.ok(!keys.includes(forbidden), forbidden);
    assert.ok(!stripe.createCalls.at(-1).params.card);
  });

  it('is only for advising students, each working on their own checkouts', SLOW, async () => {
    assertError(await openCheckout(null), 401);

    const normal = await createUser('student');
    assertError(await openCheckout((await login(normal)).accessToken), 403, 'Only advising students have a wallet');

    for (const role of ['advisor', 'coordinator', 'administrator']) {
      const staff = await createUser(role);
      assertError(await openCheckout((await login(staff)).accessToken), 403, 'Forbidden');
    }

    const owner = await openedTopUp();
    const other = await advisingStudent();
    assertError(await getCheckout(other.token, owner.checkout.reference), 404, 'Checkout not found');
    assertError(await cancel(other.token, owner.checkout.reference), 404, 'Checkout not found');
    assert.equal((await paymentOf(owner.checkout)).status, 'pending');
  });

  it('a frozen wallet cannot be topped up; a payment that arrives anyway is refunded', SLOW, async () => {
    const { user, token, checkout } = await openedTopUp();
    await Wallet.create({ student: user._id, balance: 5000, status: 'frozen' });

    assertError(await openCheckout(token), 409, 'A frozen wallet cannot be topped up');

    await payCheckout(stripe, checkout);
    assert.ok(stripe.refunded.some((r) => r.params.payment_intent === checkout.sessionId));
    assert.equal(stripe.refunded.at(-1).options.idempotencyKey, `refund:${checkout.sessionId}`);
    const payment = await paymentOf(checkout);
    assert.equal(payment.status, 'failed');
    assert.equal(payment.failureReason, 'Refunded: A frozen wallet cannot be topped up');
    assert.equal((await walletOf(user)).balance, 5000);
    assert.equal(await entriesOf(user), 0);
  });
  it('saves the five starter cards to the student’s Stripe customer once, in their name, never the number', SLOW, async () => {
    const { user, token } = await advisingStudent();

    const first = await savedCards(token);
    assert.equal(first.status, 200, first.text);
    assert.deepEqual(
      first.body.cards.map((c) => `${c.brand} ${c.last4}`),
      ['visa 4242', 'mastercard 4444', 'amex 8431', 'visa 3184', 'visa 0341']
    );
    for (const card of first.body.cards) {
      assert.match(card.id, /^pm_/);
      assert.equal(card.holderName, user.fullName.toUpperCase().replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim());
      assert.match(card.expMonth, /^\d{2}$/);
      assert.match(card.expYear, /^\d{4}$/);
      assert.equal(card.expired, false);
      assert.ok(!('number' in card) && !('cvv' in card));
    }

    // Opening the page again shows the same cards and saves nothing more
    const again = await savedCards(token);
    assert.deepEqual(again.body.cards.map((c) => c.id), first.body.cards.map((c) => c.id));
    const link = await GatewayCustomer.findOne({ student: user._id }).lean();
    assert.equal(link.starterCardsIssued, true);
    assert.equal(stripe.customers.saved.get(link.stripeCustomerId).length, 5);
  });

  it('opens every checkout for the student’s own Stripe customer, so a saved card can pay it', SLOW, async () => {
    const one = await advisingStudent();
    const two = await advisingStudent();
    await savedCards(one.token);

    await openCheckout(one.token);
    const firstCustomer = stripe.createCalls.at(-1).params.customer;
    await openCheckout(one.token);
    assert.equal(stripe.createCalls.at(-1).params.customer, firstCustomer);
    assert.equal(firstCustomer, (await GatewayCustomer.findOne({ student: one.user._id }).lean()).stripeCustomerId);

    // A student who never opened the saved cards gets a customer of their own
    await openCheckout(two.token);
    const secondCustomer = stripe.createCalls.at(-1).params.customer;
    assert.match(secondCustomer, /^cus_/);
    assert.notEqual(secondCustomer, firstCustomer);
  });

  it('saved cards are for students only', SLOW, async () => {
    assertError(await api().get('/api/gateway/cards'), 401);
    const advisor = await createUser('advisor');
    assertError(await savedCards((await login(advisor)).accessToken), 403, 'Forbidden');
  });
});
