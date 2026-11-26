// API tests for the card gateway on Stripe (/api/gateway), run against Timeplex_test.
// Stripe's API is replaced by a fake client (helpers/stripeFake.js) that records every call; webhook
// events are signed with Stripe's own test header and checked by the real signature verification.
// A wallet top-up is one Payment per attempt (purpose wallet_top_up, method gateway, provider stripe)
// with one PaymentIntent, and, once Stripe's webhook says it succeeded, one credit LedgerEntry (source
// wallet_top_up). Marking a payment paid and crediting the wallet happen in one transaction, so these
// tests need a MongoDB that supports transactions (Atlas, or a local replica set).
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import GatewayCard from '../src/modules/gateway/gatewayCard.model.js';
import { STARTER_NUMBERS, holderNameOf } from '../src/modules/gateway/gateway.rules.js';
import { cairoYearMonth } from '../src/core/utils/cairoDate.js';
import { SLOT, savedCards } from './helpers/gatewayCards.js';
import {
  DECLINES,
  declineCheckout,
  deliver,
  installStripeFake,
  payCheckout,
  postWebhook,
  removeStripeFake,
  signedEvent,
} from './helpers/stripeFake.js';
import { buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { allKeys, api, assertError, createUser, login, withEnv } from './helpers/authFixtures.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const CHECKOUTS = '/api/gateway/checkouts';

let stripe;

const post = (path, token, body) => {
  const req = api().post(path);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};
const get = (path, token) => {
  const req = api().get(path);
  if (token) req.set('Authorization', `Bearer ${token}`);
  return req;
};

const openCheckout = (token, body = {}) => post(CHECKOUTS, token, { purpose: 'wallet_top_up', amount: 25000, ...body });
const checkoutOf = (token, reference) => get(`${CHECKOUTS}/${reference}`, token);
const cancel = (token, reference) => post(`${CHECKOUTS}/${reference}/cancel`, token);
const getAs = (token) => (path) => get(path, token);

const paymentOf = (checkout) => Payment.findOne({ reference: checkout.reference }).lean();
const balanceOf = async (user) => (await Wallet.findOne({ student: user._id }).lean())?.balance ?? null;
const entriesOf = (user) => LedgerEntry.countDocuments({ student: user._id });

async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  return { user, token: accessToken };
}

// An advising student with an open checkout → { user, token, checkout, clientSecret }
async function openedCheckout(body) {
  const student = await advisingStudent();
  const res = await openCheckout(student.token, body);
  assert.equal(res.status, 201, res.text);
  return { ...student, ...res.body };
}

const setup = () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
    stripe = installStripeFake();
  }, VERY_SLOW);

  after(async () => {
    removeStripeFake();
    await dropTestDb();
  }, VERY_SLOW);
};

describe('Stripe gateway: opening a checkout', () => {
  setup();

  it('opens a pending Stripe payment with a PaymentIntent and returns its client secret', SLOW, async () => {
    const { user, token } = await advisingStudent();
    const res = await openCheckout(token);

    assert.equal(res.status, 201, res.text);
    assert.deepEqual(Object.keys(res.body).sort(), ['checkout', 'clientSecret']);
    const { checkout, clientSecret } = res.body;
    assert.match(checkout.reference, /^PAY-\d{6}$/);
    assert.equal(checkout.purpose, 'wallet_top_up');
    assert.equal(checkout.amount, 25000);
    assert.equal(checkout.currency, 'EGP');
    assert.equal(checkout.status, 'pending');
    assert.equal(checkout.attemptNo, 1);
    assert.equal(checkout.provider, 'stripe');
    assert.match(checkout.sessionId, /^pi_/);
    assert.equal(checkout.transactionRef, null);
    assert.equal(clientSecret, `${checkout.sessionId}_secret_fake`);

    const payment = await paymentOf(checkout);
    assert.equal(String(payment.student), user.id);
    assert.equal(payment.method, 'gateway');
    assert.equal(payment.gateway.sessionId, checkout.sessionId);

    const { params, options } = stripe.calls.create.at(-1);
    assert.equal(params.amount, 25000);
    assert.equal(params.currency, 'egp');
    assert.deepEqual(params.automatic_payment_methods, { enabled: true });
    assert.deepEqual(params.metadata, {
      paymentId: String(payment._id),
      paymentReference: checkout.reference,
      studentId: user.id,
      purpose: 'wallet_top_up',
    });
    assert.equal(options.idempotencyKey, `checkout:${payment._id}`);

    // Nothing is credited until Stripe says the card was charged
    assert.equal(await Wallet.countDocuments({ student: user._id }), 0);
    assert.equal(await entriesOf(user), 0);
  });

  it('refuses amounts outside EGP 50 to 20,000 and malformed requests', SLOW, async () => {
    const { token } = await advisingStudent();
    assertError(await openCheckout(token, { amount: 4999 }), 400, 'The smallest amount is 50 EGP');
    assertError(await openCheckout(token, { amount: 2_000_001 }), 400, 'The largest amount is 20,000 EGP');
    assertError(await openCheckout(token, { amount: 100.5 }), 400);
    assertError(await openCheckout(token, { amount: undefined }), 400);
    assertError(await openCheckout(token, { purpose: 'extra_hours' }), 400);
    assert.equal((await openCheckout(token, { amount: 5000 })).status, 201);
    assert.equal((await openCheckout(token, { amount: 2_000_000 })).status, 201);
  });

  it('never takes card data: card fields sent when opening are dropped', SLOW, async () => {
    const { token } = await advisingStudent();
    const res = await openCheckout(token, { card: { number: '4242424242424242', cvv: '123' } });
    assert.equal(res.status, 201, res.text);
    const stored = await paymentOf(res.body.checkout);
    for (const key of ['card', 'number', 'cvv']) assert.ok(!allKeys(stored).includes(key));
    assert.ok(!JSON.stringify(stripe.calls.create.at(-1)).includes('4242424242424242'));
  });

  it('a Stripe error closes the attempt as failed without showing Stripe’s message', SLOW, async () => {
    const { user, token } = await advisingStudent();

    stripe.failNextCreate('Amount must convert to at least 50 cents.', 'amount_too_small');
    assertError(await openCheckout(token), 400, 'This amount is too small for a card payment');

    stripe.failNextCreate('Internal secret detail from Stripe', 'api_error');
    const res = await openCheckout(token);
    assertError(res, 502);
    assert.doesNotMatch(res.body.message, /secret detail/);

    const attempts = await Payment.find({ student: user._id }).sort({ _id: 1 }).lean();
    assert.deepEqual(attempts.map((p) => p.status), ['failed', 'failed']);
  });

  it('opening a new checkout cancels the one left open, here and on Stripe', SLOW, async () => {
    const { token, checkout: first } = await openedCheckout();
    const second = (await openCheckout(token)).body.checkout;

    const left = await paymentOf(first);
    assert.equal(left.status, 'cancelled');
    assert.equal(left.failureReason, 'Checkout abandoned');
    assert.equal(stripe.intents.get(first.sessionId).status, 'canceled');
    assert.equal((await paymentOf(second)).status, 'pending');
  });

  it('answers 503 when Stripe is not configured, and refuses live keys', SLOW, async () => {
    const { token } = await advisingStudent();
    removeStripeFake();
    try {
      await withEnv('STRIPE_SECRET_KEY', '', async () => {
        assertError(await openCheckout(token), 503, 'Card payments are not configured on this server');
      });
      await withEnv('STRIPE_SECRET_KEY', 'sk_live_not_a_real_key', async () => {
        assertError(await openCheckout(token), 503, 'Only Stripe sandbox (sk_test_) keys are allowed');
      });
    } finally {
      stripe = installStripeFake();
    }
  });
});

describe('Stripe gateway: the webhook pays a checkout', () => {
  setup();

  it('succeeded: the payment is marked paid and the wallet credited with one ledger entry', SLOW, async () => {
    const { user, token, checkout } = await openedCheckout({ amount: 50000 });
    await Wallet.create({ student: user._id, balance: 107450 });

    // Before the webhook the page sees it pending
    assert.equal((await checkoutOf(token, checkout.reference)).body.checkout.status, 'pending');
    await payCheckout(stripe, checkout);

    const res = await checkoutOf(token, checkout.reference);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'paid');
    assert.equal(res.body.checkout.transactionRef, checkout.sessionId);
    assert.ok(res.body.checkout.paidAt);
    assert.equal(res.body.wallet.balance, 157450);
    assert.equal(res.body.wallet.currency, 'EGP');
    assert.match(res.body.wallet.ledgerReference, /^WTX-\d{6}$/);

    const payment = await paymentOf(checkout);
    const entries = await LedgerEntry.find({ student: user._id }).lean();
    assert.equal(entries.length, 1);
    const [entry] = entries;
    assert.equal(entry.type, 'credit');
    assert.equal(entry.source, 'wallet_top_up');
    assert.equal(entry.amount, 50000);
    assert.equal(entry.balanceAfter, 157450);
    assert.equal(String(entry.payment), String(payment._id));
    assert.equal(entry.idempotencyKey, `pay:${payment._id}`);
    assert.equal(entry.reference, res.body.wallet.ledgerReference);
  });

  it('the first top-up creates the wallet of a student who has none', SLOW, async () => {
    const { user, checkout } = await openedCheckout({ amount: 12345 });
    await payCheckout(stripe, checkout);
    const wallet = await Wallet.findOne({ student: user._id }).lean();
    assert.equal(wallet.balance, 12345);
    assert.equal(wallet.status, 'active');
  });

  it('the same event sent again, or twice at once, credits the wallet once', SLOW, async () => {
    const { user, checkout } = await openedCheckout({ amount: 30000 });
    const intent = stripe.succeed(checkout.sessionId);
    const event = signedEvent('payment_intent.succeeded', intent, { id: 'evt_same' });

    const results = await Promise.all([1, 2, 3].map(() => postWebhook(event.payload, event.signature)));
    for (const res of results) assert.equal(res.status, 200, res.text);
    await deliver('payment_intent.succeeded', intent, { id: 'evt_same' });

    assert.equal(await balanceOf(user), 30000);
    assert.equal(await entriesOf(user), 1);
  });

  it('payment_failed: the attempt is failed with Stripe’s reason and the wallet is unchanged', SLOW, async () => {
    const { user, token, checkout } = await openedCheckout();
    await Wallet.create({ student: user._id, balance: 1000 });
    await declineCheckout(stripe, checkout, 'insufficient_funds');

    const { body } = await checkoutOf(token, checkout.reference);
    assert.equal(body.checkout.status, 'failed');
    assert.equal(body.checkout.failureReason, DECLINES.insufficient_funds);
    assert.equal(body.wallet, null);
    assert.equal(await balanceOf(user), 1000);
    assert.equal(await entriesOf(user), 0);

    const retry = await openCheckout(token, { retryOf: checkout.reference });
    assert.equal(retry.status, 201, retry.text);
    assert.equal(retry.body.checkout.attemptNo, 2);
    await payCheckout(stripe, retry.body.checkout);
    assert.equal(await balanceOf(user), 26000);
  });

  it('a retry asked before the decline’s webhook arrives closes the declined attempt itself', SLOW, async () => {
    const { token, checkout } = await openedCheckout();
    const declined = stripe.decline(checkout.sessionId, 'expired_card');

    const retry = await openCheckout(token, { retryOf: checkout.reference });
    assert.equal(retry.status, 201, retry.text);
    assert.equal(retry.body.checkout.attemptNo, 2);
    const previous = await paymentOf(checkout);
    assert.equal(previous.status, 'failed');
    assert.equal(previous.failureReason, DECLINES.expired_card);
    assert.ok(stripe.calls.cancel.includes(checkout.sessionId));

    // The late webhook changes nothing
    await deliver('payment_intent.payment_failed', declined);
    assert.equal((await paymentOf(checkout)).failureReason, DECLINES.expired_card);
  });

  it('a checkout Stripe has not declined cannot be retried', SLOW, async () => {
    const { token, checkout } = await openedCheckout();
    assertError(await openCheckout(token, { retryOf: checkout.reference }), 409, 'Only a failed or cancelled checkout can be retried');
    assert.equal((await paymentOf(checkout)).status, 'pending');
  });

  it('a success that arrives after a decline or after the page was closed is still paid', SLOW, async () => {
    const declined = await openedCheckout({ amount: 7000 });
    await declineCheckout(stripe, declined.checkout);
    await payCheckout(stripe, declined.checkout);
    const paidAfterDecline = await paymentOf(declined.checkout);
    assert.equal(paidAfterDecline.status, 'paid');
    assert.equal(paidAfterDecline.failureReason, undefined);
    assert.equal(await balanceOf(declined.user), 7000);

    const closed = await openedCheckout({ amount: 8000 });
    assert.equal((await cancel(closed.token, closed.checkout.reference)).status, 200);
    await deliver('payment_intent.succeeded', stripe.succeed(closed.checkout.sessionId));
    assert.equal((await paymentOf(closed.checkout)).status, 'paid');
    assert.equal(await balanceOf(closed.user), 8000);
  });

  it('ignores a success whose amount or currency differs from the payment', SLOW, async () => {
    const amount = await openedCheckout({ amount: 10000 });
    await deliver('payment_intent.succeeded', stripe.succeed(amount.checkout.sessionId, { amount: 100 }));
    const currency = await openedCheckout({ amount: 10000 });
    await deliver('payment_intent.succeeded', stripe.succeed(currency.checkout.sessionId, { currency: 'usd' }));

    for (const { user, checkout } of [amount, currency]) {
      assert.equal((await paymentOf(checkout)).status, 'pending');
      assert.equal(await entriesOf(user), 0);
    }
  });

  it('a success for a wallet frozen meanwhile is refunded on Stripe, once', SLOW, async () => {
    const { user, token, checkout } = await openedCheckout();
    await Wallet.create({ student: user._id, balance: 5000, status: 'frozen' });
    const intent = stripe.succeed(checkout.sessionId);

    await deliver('payment_intent.succeeded', intent);
    await Wallet.updateOne({ student: user._id }, { status: 'active' });
    await deliver('payment_intent.succeeded', intent);

    const payment = await paymentOf(checkout);
    assert.equal(payment.status, 'failed');
    assert.equal(payment.failureReason, 'Refunded: A frozen wallet cannot be topped up');
    assert.equal(await balanceOf(user), 5000);
    assert.equal(await entriesOf(user), 0);
    assert.equal(stripe.refundedIntents.size, 1);
    for (const call of stripe.calls.refunds) assert.equal(call.options.idempotencyKey, `refund:${intent.id}`);
    assert.equal((await checkoutOf(token, checkout.reference)).body.checkout.failureReason, payment.failureReason);
  });

  it('ignores events it does not know and intents that are not ours', SLOW, async () => {
    await deliver('payment_intent.succeeded', { id: 'pi_someone_else', object: 'payment_intent', amount: 5000, currency: 'egp' });
    await deliver('charge.refunded', { id: 'ch_1', object: 'charge' });
  });

  it('refuses a missing or wrong signature and a tampered body', SLOW, async () => {
    const { checkout } = await openedCheckout();
    const intent = stripe.succeed(checkout.sessionId);
    const { payload, signature } = signedEvent('payment_intent.succeeded', intent);

    assertError(await postWebhook(payload), 400, 'Invalid Stripe signature');
    assertError(await postWebhook(payload, 't=1,v1=deadbeef'), 400, 'Invalid Stripe signature');
    const wrongSecret = signedEvent('payment_intent.succeeded', intent, { secret: 'whsec_other' });
    assertError(await postWebhook(wrongSecret.payload, wrongSecret.signature), 400, 'Invalid Stripe signature');
    assertError(await postWebhook(payload.replace('"amount":25000', '"amount":1'), signature), 400, 'Invalid Stripe signature');

    assert.equal((await paymentOf(checkout)).status, 'pending');
  });
});

describe('Stripe gateway: cancelling and access', () => {
  setup();

  it('cancelling closes the checkout here and its intent on Stripe; a paid one cannot be cancelled', SLOW, async () => {
    const { token, checkout } = await openedCheckout();
    const res = await cancel(token, checkout.reference);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'cancelled');
    assert.equal(stripe.intents.get(checkout.sessionId).status, 'canceled');
    assert.equal((await cancel(token, checkout.reference)).status, 200);

    const paid = await openedCheckout();
    await payCheckout(stripe, paid.checkout);
    assertError(await cancel(paid.token, paid.checkout.reference), 409, 'This checkout is already paid');
  });

  it('is only for advising students, each seeing only their own checkouts', SLOW, async () => {
    assertError(await openCheckout(null), 401);
    assertError(await get('/api/gateway/cards'), 401);

    const normal = await createUser('student');
    assertError(await openCheckout((await login(normal)).accessToken), 403, 'Only advising students have a wallet');

    for (const role of ['advisor', 'coordinator', 'administrator']) {
      const staff = await createUser(role);
      const { accessToken } = await login(staff);
      assertError(await openCheckout(accessToken), 403, 'Forbidden');
      assertError(await get('/api/gateway/cards', accessToken), 403, 'Forbidden');
    }

    const owner = await openedCheckout();
    const other = await advisingStudent();
    assertError(await checkoutOf(other.token, owner.checkout.reference), 404, 'Checkout not found');
    assertError(await cancel(other.token, owner.checkout.reference), 404, 'Checkout not found');
    assertError(await openCheckout(other.token, { retryOf: owner.checkout.reference }), 404, 'Checkout not found');
    assertError(await checkoutOf(owner.token, 'not-a-reference'), 400);
    assert.equal((await paymentOf(owner.checkout)).status, 'pending');
  });

  it('a frozen wallet cannot open a top-up', SLOW, async () => {
    const { user, token } = await advisingStudent();
    await Wallet.create({ student: user._id, balance: 5000, status: 'frozen' });
    assertError(await openCheckout(token), 409, 'A frozen wallet cannot be topped up');
  });

  it('the old card-details endpoint is gone', SLOW, async () => {
    const { token, checkout } = await openedCheckout();
    const res = await post(`${CHECKOUTS}/${checkout.reference}/complete`, token, { card: { number: '4242424242424242' } });
    assert.equal(res.status, 404);
  });
});

describe('Stripe gateway: saved cards', () => {
  setup();

  it('issues the five Stripe test cards once, the same numbers for every student', SLOW, async () => {
    const first = await advisingStudent();
    const second = await advisingStudent();
    const cards = await savedCards(getAs(first.token));
    const again = await savedCards(getAs(first.token));
    const others = await savedCards(getAs(second.token));

    assert.deepEqual(cards.map((c) => c.number), STARTER_NUMBERS);
    assert.deepEqual(others.map((c) => c.number), STARTER_NUMBERS);
    assert.deepEqual(again.map((c) => c.id), cards.map((c) => c.id));
    assert.equal(await GatewayCard.countDocuments({ holder: first.user._id }), 5);

    const today = cairoYearMonth();
    assert.equal(cards[SLOT.visa - 1].expired, false);
    assert.equal(cards[SLOT.endsThisMonth - 1].expMonth, String(today.month).padStart(2, '0'));
    assert.equal(cards[SLOT.endsThisMonth - 1].expired, false);
    assert.equal(cards[SLOT.expired - 1].expired, true);
    assert.deepEqual(cards.map((c) => c.brand), ['visa', 'mastercard', 'visa', 'mastercard', 'visa']);
    for (const card of cards) {
      assert.deepEqual(Object.keys(card).sort(), ['brand', 'expMonth', 'expYear', 'expired', 'holderName', 'id', 'last4', 'number']);
      assert.equal(card.last4, card.number.slice(-4));
      assert.equal(card.holderName, holderNameOf(first.user.fullName));
    }
  });

  it('replaces cards from before Stripe with the Stripe test cards', SLOW, async () => {
    const { user, token } = await advisingStudent();
    await GatewayCard.collection.insertOne({
      holder: user._id,
      slot: 1,
      brand: 'visa',
      number: '4111222233334444',
      holderName: 'OLD CARD',
      expMonth: 1,
      expYear: 2030,
      cvvHash: 'old-hash',
      balance: 100,
      status: 'active',
    });

    const cards = await savedCards(getAs(token));
    assert.deepEqual(cards.map((c) => c.number), STARTER_NUMBERS);
    assert.equal(await GatewayCard.countDocuments({ holder: user._id }), 5);
    assert.equal(await GatewayCard.countDocuments({ number: '4111222233334444' }), 0);
  });
});
