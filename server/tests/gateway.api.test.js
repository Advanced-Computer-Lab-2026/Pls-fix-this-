// API tests for the sandbox card gateway (/api/gateway), run against Timeplex_test. Every card entered
// is checked by the server against the cards the sandbox bank issued (GatewayCard), with the expiry
// compared to today's date at payment time.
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
import GatewayCard from '../src/modules/gateway/gatewayCard.model.js';
import { luhnCheckDigit } from '../src/modules/gateway/gateway.rules.js';
import { cairoYearMonth } from '../src/core/utils/cairoDate.js';
import { SLOT, cardBody, savedCards } from './helpers/gatewayCards.js';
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
const complete = (token, reference, card) => post(`${CHECKOUTS}/${reference}/complete`, token, { card });
const getAs = (token) => (path) => api().get(path).set('Authorization', `Bearer ${token}`);
const cancel = (token, reference) => post(`${CHECKOUTS}/${reference}/cancel`, token);

// An advising student, with the cards saved to their account (card(slot, overrides) → the body to pay with)
async function advisingStudent() {
  const user = await createUser('student', { studentType: 'advising' });
  const { accessToken } = await login(user);
  const cards = await savedCards(getAs(accessToken));
  const card = (slot = SLOT.good, overrides) => cardBody(cards[slot - 1], overrides);
  return { user, token: accessToken, cards, card };
}

const balanceOf = async (saved) => (await GatewayCard.findById(saved.id).lean()).balance;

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
    const { user, token, card } = await advisingStudent();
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
    const { user, token, card } = await advisingStudent();
    await Wallet.create({ student: user._id, balance: 107450 });
    const { checkout } = (await openCheckout(token, { amount: 50000 })).body;

    const res = await complete(token, checkout.reference, card());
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
    const { user, token, card } = await advisingStudent();
    const { checkout } = (await openCheckout(token, { amount: 10000 })).body;
    const res = await complete(token, checkout.reference, card());

    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.wallet.balance, 10000);
    const wallet = await Wallet.findOne({ student: user._id }).lean();
    assert.equal(wallet.balance, 10000);
    assert.equal(wallet.status, 'active');
  });

  it('approving the same checkout twice credits the wallet once and charges the card once', SLOW, async () => {
    const { user, token, card, cards } = await advisingStudent();
    const { checkout } = (await openCheckout(token, { amount: 30000 })).body;

    const [first, second] = await Promise.all([
      complete(token, checkout.reference, card()),
      complete(token, checkout.reference, card()),
    ]);
    // Whichever answer lost the race is either told it changed nothing (200) or refused (409)
    assert.ok([first.status, second.status].includes(200), `${first.text} / ${second.text}`);
    for (const res of [first, second]) assert.ok([200, 409].includes(res.status), res.text);

    const again = await complete(token, checkout.reference, card());
    assert.equal(again.status, 200, again.text);
    assert.equal(again.body.checkout.status, 'paid');
    assert.equal(again.body.wallet, null);

    assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 30000);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 1);
    assert.equal(await balanceOf(cards[SLOT.good - 1]), 50_000_00 - 30000);
  });

  it('a declined card is saved as a failed attempt and moves no money; the retry is attempt 2', SLOW, async () => {
    const { user, token, card } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;

    // The low-balance card holds 150 EGP; the checkout is for 250 EGP
    const declined = await complete(token, checkout.reference, card(SLOT.lowBalance));
    assert.equal(declined.status, 200, declined.text);
    assert.equal(declined.body.checkout.status, 'failed');
    assert.equal(declined.body.checkout.failureReason, 'The card has insufficient funds');
    assert.equal(declined.body.checkout.transactionRef, null);
    assert.equal(declined.body.wallet, null);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);

    // A failed attempt cannot be approved afterwards
    assertError(await complete(token, checkout.reference, card()), 409, 'This checkout is already failed');

    const retry = await openCheckout(token, { retryOf: checkout.reference });
    assert.equal(retry.status, 201, retry.text);
    assert.equal(retry.body.checkout.attemptNo, 2);
    assert.notEqual(retry.body.checkout.reference, checkout.reference);

    const paid = await complete(token, retry.body.checkout.reference, card());
    assert.equal(paid.body.wallet.balance, 25000);
    // Both attempts stay on record
    const attempts = await Payment.find({ student: user._id }).sort({ attemptNo: 1 }).lean();
    assert.deepEqual(attempts.map((p) => [p.attemptNo, p.status]), [[1, 'failed'], [2, 'paid']]);
  });

  it('a cancelled checkout is saved as cancelled and can no longer be paid', SLOW, async () => {
    const { user, token, card } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;

    const res = await cancel(token, checkout.reference);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.checkout.status, 'cancelled');
    assert.equal((await cancel(token, checkout.reference)).status, 200);

    assertError(await complete(token, checkout.reference, card()), 409, 'This checkout is already cancelled');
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
    for (const { token, card } of [a, b]) {
      for (let i = 0; i < 2; i += 1) {
        const { checkout } = (await openCheckout(token)).body;
        assert.equal((await complete(token, checkout.reference, card())).status, 200);
      }
    }
    assert.equal((await openCheckout(a.token)).status, 201);
    assert.equal((await openCheckout(b.token)).status, 201);
    assert.equal((await Wallet.findOne({ student: a.user._id }).lean()).balance, 50000);
  });

  it('never stores the card on the payment or returns it, and ignores card fields when opening', SLOW, async () => {
    const { token, card } = await advisingStudent();
    const paidWith = card();
    const opened = await openCheckout(token, { ...paidWith, cardNumber: paidWith.number });
    assert.equal(opened.status, 201, opened.text);
    const { reference } = opened.body.checkout;
    const done = await complete(token, reference, paidWith);
    assert.equal(done.status, 200, done.text);

    const stored = await Payment.collection.findOne({ reference });
    const entry = await LedgerEntry.collection.findOne({ paymentReference: reference });
    for (const doc of [stored, entry, opened.body, done.body]) {
      const text = JSON.stringify(doc);
      assert.ok(!text.includes(paidWith.number.slice(-8)), text);
      assert.ok(!text.includes(paidWith.name), text);
      for (const key of allKeys(doc)) assert.ok(!/card|cvv|number/i.test(key), `unexpected key ${key}`);
    }
  });

  it('a validation error never repeats the card details', SLOW, async () => {
    const { token, card } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;
    const res = await complete(token, checkout.reference, card(SLOT.good, { number: '4111x1111', cvv: '98765' }));
    assertError(res, 400);
    assert.match(res.body.message, /The card number is not valid/);
    assert.match(res.body.message, /The security code is not valid/);
    assert.ok(!res.text.includes('4111') && !res.text.includes('98765'), res.text);
  });

  it('refuses amounts outside the limits and malformed requests', SLOW, async () => {
    const { token, card } = await advisingStudent();
    assertError(await openCheckout(token, { amount: 999 }), 400, 'The smallest amount is 10 EGP');
    assertError(await openCheckout(token, { amount: 2000001 }), 400, 'The largest amount is 20,000 EGP');
    assertError(await openCheckout(token, { amount: 100.5 }), 400);
    assertError(await openCheckout(token, { amount: undefined }), 400);
    assertError(await openCheckout(token, { purpose: 'extra_hours' }), 400);

    const { checkout } = (await openCheckout(token)).body;
    assertError(await post(`${CHECKOUTS}/${checkout.reference}/complete`, token, { outcome: 'approved' }), 400, 'The card details are required');
    assertError(await complete(token, checkout.reference, card(SLOT.good, { month: '13' })), 400, 'The expiry month is not valid');
    assertError(await complete(token, checkout.reference, card(SLOT.good, { name: '' })), 400, 'The card holder is required');
    assertError(await complete(token, 'not-a-reference', card()), 400);
    assertError(await complete(token, 'PAY-999999', card()), 404, 'Checkout not found');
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
    assertError(await complete(other.token, checkout.reference, other.card()), 404, 'Checkout not found');
    assertError(await cancel(other.token, checkout.reference), 404, 'Checkout not found');
    assert.equal((await Payment.findOne({ reference: checkout.reference }).lean()).status, 'pending');
  });

  it('a frozen wallet cannot be topped up', SLOW, async () => {
    const { user, token, card } = await advisingStudent();
    const { checkout } = (await openCheckout(token)).body;
    await Wallet.create({ student: user._id, balance: 5000, status: 'frozen' });

    assertError(await openCheckout(token), 409, 'A frozen wallet cannot be topped up');
    assertError(await complete(token, checkout.reference, card()), 409, 'A frozen wallet cannot be topped up');
    assert.equal((await Wallet.findOne({ student: user._id }).lean()).balance, 5000);
    assert.equal(await LedgerEntry.countDocuments({ student: user._id }), 0);
  });
});

describe("Sandbox gateway: saved cards and the bank's checks", () => {
  before(async () => {
    await connectTestDb();
    await clearTestDb();
    await buildIndexes();
  }, VERY_SLOW);

  after(async () => {
    await dropTestDb();
  }, VERY_SLOW);

  const luhnValid = (number) => luhnCheckDigit(number.slice(0, -1)) === number.slice(-1);

  it('issues the starter cards once and lists them without the security code', SLOW, async () => {
    const user = await createUser('student', { studentType: 'advising' });
    const { accessToken } = await login(user);
    const get = getAs(accessToken);

    // Two first visits at once still issue one set
    const [first, second] = await Promise.all([savedCards(get), savedCards(get)]);
    assert.equal(first.length, 5);
    assert.deepEqual(second.map((c) => c.id), first.map((c) => c.id));
    assert.equal(await GatewayCard.countDocuments({ holder: user._id }), 5);
    assert.deepEqual((await savedCards(get)).map((c) => c.number), first.map((c) => c.number));

    const today = cairoYearMonth();
    for (const card of first) {
      assert.deepEqual(Object.keys(card).sort(), ['brand', 'expMonth', 'expYear', 'expired', 'holderName', 'id', 'last4', 'number']);
      assert.match(card.number, /^\d{16}$/);
      assert.ok(luhnValid(card.number), card.number);
      assert.equal(card.last4, card.number.slice(-4));
      assert.equal(card.holderName, user.fullName.replace(/[0-9]/g, '').trim().toUpperCase());
      assert.match(card.expMonth, /^(0[1-9]|1[0-2])$/);
    }
    assert.deepEqual(first.map((c) => c.brand), ['visa', 'mastercard', 'visa', 'mastercard', 'visa']);
    assert.deepEqual(first.map((c) => c.expired), [false, false, false, true, false]);
    // The second card is good through the end of this month
    assert.deepEqual([Number(first[1].expMonth), Number(first[1].expYear)], [today.month, today.year]);

    const stored = await GatewayCard.findOne({ holder: user._id }).lean();
    assert.ok(stored.cvvHash.startsWith('$2'), 'the security code is stored as a bcrypt hash');
    assert.ok(!JSON.stringify(first).includes(stored.cvvHash));
  });

  it('turns down each kind of bad card, saving every try as a failed attempt', SLOW, async () => {
    const { user, token, card } = await advisingStudent();
    const unknownPartial = `4${'0'.repeat(14)}`;
    const unknownNumber = unknownPartial + luhnCheckDigit(unknownPartial);
    const cases = [
      [card(SLOT.expired), 'The card has expired'],
      [card(SLOT.blocked), 'The card was declined'],
      [card(SLOT.lowBalance), 'The card has insufficient funds'],
      [card(SLOT.good, { cvv: '999' }), 'The security code is incorrect'],
      [card(SLOT.good, { name: 'SOMEONE ELSE' }), 'The name or expiry date does not match this card'],
      [card(SLOT.good, { year: String(Number(card().year) + 1) }), 'The name or expiry date does not match this card'],
      [card(SLOT.good, { number: unknownNumber }), 'The card was not recognised'],
    ];
    let retryOf;
    for (const [body, reason] of cases) {
      const { checkout } = (await openCheckout(token, { amount: 25000, ...(retryOf && { retryOf }) })).body;
      const res = await complete(token, checkout.reference, body);
      assert.equal(res.status, 200, res.text);
      assert.equal(res.body.checkout.status, 'failed', reason);
      assert.equal(res.body.checkout.failureReason, reason);
      retryOf = checkout.reference;
    }
    assert.equal(await Payment.countDocuments({ student: user._id, status: 'failed' }), cases.length);
    assert.equal(await Wallet.countDocuments({ student: user._id }), 0);

    // The name is matched without regard to case or extra spaces
    const { checkout } = (await openCheckout(token, { amount: 25000, retryOf })).body;
    const ok = await complete(token, checkout.reference, card(SLOT.good, { name: `  ${card().name.toLowerCase()} ` }));
    assert.equal(ok.body.checkout.status, 'paid', ok.text);
  });

  it('checks the expiry against today at payment time, not when the card was saved', SLOW, async () => {
    const { token, cards, card } = await advisingStudent();
    const saved = cards[SLOT.endsThisMonth - 1];
    const today = cairoYearMonth();

    // Good through the end of this month
    const first = (await openCheckout(token)).body.checkout;
    assert.equal((await complete(token, first.reference, card(SLOT.endsThisMonth))).body.checkout.status, 'paid');

    // The same card once its month is over: its expiry month is now behind today
    const lastMonth = today.month === 1 ? { month: 12, year: today.year - 1 } : { month: today.month - 1, year: today.year };
    await GatewayCard.updateOne({ _id: saved.id }, { expMonth: lastMonth.month, expYear: lastMonth.year });
    const moved = { month: String(lastMonth.month).padStart(2, '0'), year: String(lastMonth.year) };

    const listed = (await savedCards(getAs(token)))[SLOT.endsThisMonth - 1];
    assert.equal(listed.expired, true);
    const second = (await openCheckout(token)).body.checkout;
    const res = await complete(token, second.reference, card(SLOT.endsThisMonth, moved));
    assert.equal(res.body.checkout.status, 'failed');
    assert.equal(res.body.checkout.failureReason, 'The card has expired');
  });

  it('charges the card: a card that has spent its balance is turned down', SLOW, async () => {
    const { token, cards, card } = await advisingStudent();
    await GatewayCard.updateOne({ _id: cards[SLOT.good - 1].id }, { balance: 30000 });

    const first = (await openCheckout(token, { amount: 20000 })).body.checkout;
    assert.equal((await complete(token, first.reference, card())).body.checkout.status, 'paid');
    assert.equal(await balanceOf(cards[SLOT.good - 1]), 10000);

    const second = (await openCheckout(token, { amount: 20000 })).body.checkout;
    const res = await complete(token, second.reference, card());
    assert.equal(res.body.checkout.failureReason, 'The card has insufficient funds');
    assert.equal(await balanceOf(cards[SLOT.good - 1]), 10000);
  });

  it('a card issued to one student can be used by whoever has its details, like a real card', SLOW, async () => {
    const owner = await advisingStudent();
    const other = await advisingStudent();
    const { checkout } = (await openCheckout(other.token)).body;
    const res = await complete(other.token, checkout.reference, owner.card());
    assert.equal(res.body.checkout.status, 'paid', res.text);
  });

  it('saved cards are for students only', SLOW, async () => {
    assertError(await api().get('/api/gateway/cards'), 401);
    const advisor = await createUser('advisor');
    assertError(await getAs((await login(advisor)).accessToken)('/api/gateway/cards'), 403, 'Forbidden');
  });
});
