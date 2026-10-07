// API tests for GET /api/wallets/me, run against Timeplex_test. Requirement 89 on the sheet: an Advising
// Student views their wallet balance and wallet transaction history, and "the history shows refund credits
// and payment debits with the amount, date, related request or payment, and resulting balance".
//
// Nothing in the application creates a wallet or a ledger entry yet, so every fixture is saved through the
// models, where the ledger's own rules stay in force (append-only, one rule per source).
//
// The endpoint is not described in DOCUMENTATION.md, so no document lists its response keys. What these
// tests expect comes from the sheet, CLAUDE.md and section 1 of DOCUMENTATION.md, written out by hand; the
// key names are the ones the wallet and ledger models use. Where none of those settles a question, the
// test reports what the API does (t.diagnostic, prefixed "req89:") instead of asserting a rule of its own.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import {
  TEST_DB_NAME,
  assertTestDb,
  buildIndexes,
  clearTestDb,
  commandsByDatabase,
  connectTestDb,
  dropTestDb,
} from './helpers/testDb.js';
import {
  allKeys,
  api,
  assertError,
  createUser,
  login,
  logoutWith,
  signAccess,
  startSession,
  updateUser,
} from './helpers/authFixtures.js';
import { mockResend, outbox } from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const WALLET = '/api/wallets/me';

const STAFF_ROLES = ['advisor', 'coordinator', 'administrator'];

// The three messages the contract allows when there is no valid access token
const UNAUTHENTICATED = /^(Not authenticated|Invalid token|Token expired)$/;

const OBJECT_ID = /^[0-9a-f]{24}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;

// What the sheet says every history entry shows, under the ledger's key names: whether it is a credit or a
// debit, the amount, the date, the related payment, and the resulting balance
const SHEET_KEYS = ['type', 'amount', 'createdAt', 'payment', 'balanceAfter'];

const diag = (t, text) => t.diagnostic(`req89: ${text}`);

const newId = () => new mongoose.Types.ObjectId();

// The sheet's only actor: role student with studentType advising
const advisingStudent = (overrides = {}) => createUser('student', { studentType: 'advising', ...overrides });

// References are unique in their collection; one counter keeps them unique across the whole run
let sequence = 0;
const nextReference = (prefix) => `${prefix}-2026-${String((sequence += 1)).padStart(5, '0')}`;

// Who performed an action, in the shape the ledger stores it
const actor = (user) => ({ userId: user._id, name: user.fullName, email: user.gucEmail, role: user.role });

async function addWallet(student, fields = {}) {
  assertTestDb();
  return Wallet.create({ student: student._id, balance: 0, ...fields });
}

// The stored balance only ever moves through here or through addEntry
async function setBalance(wallet, balance) {
  assertTestDb();
  wallet.balance = balance;
  await wallet.save();
}

// One ledger entry dated `at`, saved through the model so that its rules apply. The wallet's stored
// balance moves to the entry's balanceAfter, as it would in the application.
async function addEntry(wallet, fields, at) {
  assertTestDb();
  const entry = await LedgerEntry.create({
    reference: nextReference('LED'),
    wallet: wallet._id,
    student: wallet.student,
    ...fields,
    createdAt: at,
  });
  assert.equal(entry.createdAt.toISOString(), at.toISOString(), 'the fixture date was not stored');
  await setBalance(wallet, fields.balanceAfter);
  return entry;
}

// A paid bill for one extra-hours request: the financial record and its payment, saved through their
// models. The extra-hours request and the course belong to modules that do not exist yet, so those two
// are bare ids.
async function addPaidBill(student, { amount, method, paidAt }) {
  assertTestDb();
  const extraHoursRequest = newId();
  const record = await FinancialRecord.create({
    reference: nextReference('FIN'),
    extraHoursRequest,
    student: student._id,
    items: [{ course: newId(), courseCode: 'CSEN 701', creditHours: 1, pricePerHour: amount, subtotal: amount }],
    totalAmount: amount,
    settlementOption: 'pay_now',
    status: 'paid',
  });
  assertTestDb();
  const payment = await Payment.create({
    reference: nextReference('PAY'),
    financialRecord: record._id,
    student: student._id,
    method,
    amount,
    status: 'paid',
    paidAt,
    ...(method === 'gateway' && { gateway: { provider: 'test-gateway', transactionRef: nextReference('TXN') } }),
  });
  return {
    payment: payment.id,
    paymentReference: payment.reference,
    financialRecord: record.id,
    extraHoursRequest: String(extraHoursRequest),
  };
}

const REFUNDED_AT = new Date('2026-09-10T09:30:00.000Z');
const PAID_AT = new Date('2026-09-20T14:15:30.000Z');

// The story the sheet describes. A bill paid by card is refunded into the wallet (a refund credit), and ten
// days later another bill is paid from the wallet (a payment debit). With the default amounts that is
// 1,500.00 EGP in and 900.50 EGP out, which leaves 599.50 EGP: 59950 piasters.
async function refundThenPayment(student, processedBy, { refundAmount = 150000, paymentAmount = 90050 } = {}) {
  const refunded = await addPaidBill(student, {
    amount: refundAmount,
    method: 'gateway',
    paidAt: new Date('2026-09-01T08:00:00.000Z'),
  });
  const paid = await addPaidBill(student, { amount: paymentAmount, method: 'wallet', paidAt: PAID_AT });
  const wallet = await addWallet(student);
  const refund = await addEntry(
    wallet,
    {
      type: 'credit',
      source: 'refund',
      amount: refundAmount,
      balanceAfter: refundAmount,
      payment: refunded.payment,
      paymentReference: refunded.paymentReference,
      refundReference: nextReference('RFD'),
      financialRecord: refunded.financialRecord,
      extraHoursRequest: refunded.extraHoursRequest,
      idempotencyKey: `refund:${refunded.payment}`,
      description: 'Refund of an extra-hours payment',
      createdBy: actor(processedBy),
    },
    REFUNDED_AT
  );
  const debit = await addEntry(
    wallet,
    {
      type: 'debit',
      source: 'extra_hours_payment',
      amount: paymentAmount,
      balanceAfter: refundAmount - paymentAmount,
      payment: paid.payment,
      paymentReference: paid.paymentReference,
      financialRecord: paid.financialRecord,
      extraHoursRequest: paid.extraHoursRequest,
      idempotencyKey: `pay:${paid.payment}`,
      description: 'Payment for extra credit hours',
    },
    PAID_AT
  );
  return { student, wallet, refunded, paid, refund, debit };
}

// What a student is shown of the two entries of that story with its default amounts: the five things the
// sheet lists, the references that name the related payment and request, and the entry's own reference
// and description. Nothing of the ledger's bookkeeping.
const refundCredit = ({ refund, refunded }) => ({
  reference: refund.reference,
  type: 'credit',
  source: 'refund',
  amount: 150000,
  balanceAfter: 150000,
  payment: refunded.payment,
  paymentReference: refunded.paymentReference,
  refundReference: refund.refundReference,
  financialRecord: refunded.financialRecord,
  extraHoursRequest: refunded.extraHoursRequest,
  description: 'Refund of an extra-hours payment',
  createdAt: '2026-09-10T09:30:00.000Z',
});

const paymentDebit = ({ debit, paid }) => ({
  reference: debit.reference,
  type: 'debit',
  source: 'extra_hours_payment',
  amount: 90050,
  balanceAfter: 59950,
  payment: paid.payment,
  paymentReference: paid.paymentReference,
  financialRecord: paid.financialRecord,
  extraHoursRequest: paid.extraHoursRequest,
  description: 'Payment for extra credit hours',
  createdAt: '2026-09-20T14:15:30.000Z',
});

// Only the named keys of an object: lets a test check what the sheet lists without failing on whatever
// else is sent. A key that is missing stays missing, so the comparison still fails for it.
const pick = (object, keys) => Object.fromEntries(keys.filter((key) => key in object).map((key) => [key, object[key]]));

const byDate = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt));

const getWallet = (accessToken) => api().get(WALLET).set('Authorization', `Bearer ${accessToken}`);

// Logs the user in and asks for their wallet
async function walletOf(user) {
  const { accessToken } = await login(user);
  return getWallet(accessToken);
}

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
}

// Values that identify one student's wallet: none of them may appear in a response that is not theirs
const marksOf = ({ student, wallet, refund, debit, refunded, paid }) => [
  student.id,
  wallet.id,
  refund.reference,
  refund.refundReference,
  debit.reference,
  refunded.payment,
  refunded.paymentReference,
  paid.payment,
  paid.paymentReference,
];

function assertNothingOf(res, ...scenarios) {
  const text = res.text ?? '';
  for (const scenario of scenarios) {
    for (const mark of marksOf(scenario)) {
      assert.equal(text.includes(mark), false, `${mark}, of ${scenario.student.gucEmail}, is in the response`);
    }
  }
}

// A response that is not a wallet must not carry a balance or a history either
function assertNoWallet(res) {
  for (const key of ['balance', 'history', 'wallet']) {
    assert.equal(key in (res.body ?? {}), false, `the response carries "${key}": ${res.text}`);
  }
}

// The wallet and its ledger exactly as stored
async function stored(student) {
  assertTestDb();
  return {
    wallet: await Wallet.findOne({ student: student._id }).lean(),
    entries: await LedgerEntry.find({ student: student._id }).sort({ _id: 1 }).lean(),
  };
}

// One active account per staff role, shared by the tests that do not change them
const staff = {};

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  for (const role of STAFF_ROLES) staff[role] = await createUser(role);
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('GET /api/wallets/me: what an advising student sees', () => {
  let scenario;
  let accessToken;

  before(async () => {
    const student = await advisingStudent({ fullName: 'Salma Tarek' });
    scenario = await refundThenPayment(student, staff.administrator);
    ({ accessToken } = await login(student));
  }, VERY_SLOW);

  it('answers 200 with the balance, as a whole number of piasters, and both entries of the history', SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    // 1,500.00 EGP refunded and 900.50 EGP spent leave 599.50 EGP, stored and sent as 59950 piasters
    assert.equal(res.body.balance, 59950);
    assert.ok(Array.isArray(res.body.history), 'history is not an array');
    assert.equal(res.body.history.length, 2);
    for (const entry of res.body.history) {
      assert.ok(Number.isInteger(entry.amount) && entry.amount > 0, `amount is ${JSON.stringify(entry.amount)}`);
      assert.ok(
        Number.isInteger(entry.balanceAfter) && entry.balanceAfter >= 0,
        `balanceAfter is ${JSON.stringify(entry.balanceAfter)}`
      );
    }
  });

  it('shows the refund credit with its amount, date, related payment and request, and resulting balance', SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    const credits = res.body.history.filter((entry) => entry.type === 'credit');
    assert.equal(credits.length, 1, 'the history does not hold exactly one credit');
    const expected = refundCredit(scenario);
    assert.deepEqual(pick(credits[0], Object.keys(expected)), expected);
  });

  it('shows the payment debit with its amount, date, related payment and request, and resulting balance', SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    const debits = res.body.history.filter((entry) => entry.type === 'debit');
    assert.equal(debits.length, 1, 'the history does not hold exactly one debit');
    const expected = paymentDebit(scenario);
    assert.deepEqual(pick(debits[0], Object.keys(expected)), expected);
  });

  it('reports a balance equal to the resulting balance of the newest entry', SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    const newest = [...res.body.history].sort(byDate).at(-1);
    assert.equal(newest.createdAt, '2026-09-20T14:15:30.000Z');
    assert.equal(newest.balanceAfter, 59950);
    assert.equal(res.body.balance, newest.balanceAfter);
  });

  it('carries the five things the sheet lists under the same keys in every refund credit and payment debit, even one saved with only the fields the model requires', SLOW, async (t) => {
    const student = await advisingStudent();
    const full = await refundThenPayment(student, staff.administrator);
    const payments = [newId(), newId()];
    const bareRefund = await addEntry(
      full.wallet,
      { type: 'credit', source: 'refund', amount: 30000, balanceAfter: 89950, payment: payments[0] },
      new Date('2026-09-22T10:00:00.000Z')
    );
    const barePayment = await addEntry(
      full.wallet,
      { type: 'debit', source: 'extra_hours_payment', amount: 9950, balanceAfter: 80000, payment: payments[1] },
      new Date('2026-09-23T10:00:00.000Z')
    );

    const res = await walletOf(student);

    assertOk(res);
    assert.equal(res.body.history.length, 4);
    for (const entry of res.body.history) {
      const missing = SHEET_KEYS.filter((key) => !(key in entry));
      assert.deepEqual(missing, [], `entry ${entry.reference} lacks ${missing.join(', ')}`);
      assert.ok(['credit', 'debit'].includes(entry.type), `type is ${JSON.stringify(entry.type)}`);
      assert.ok(Number.isInteger(entry.amount) && entry.amount > 0, `amount is ${JSON.stringify(entry.amount)}`);
      assert.match(entry.createdAt, ISO_DATE);
      assert.match(entry.payment, OBJECT_ID);
      assert.ok(Number.isInteger(entry.balanceAfter), `balanceAfter is ${JSON.stringify(entry.balanceAfter)}`);
    }
    const shown = (reference) => res.body.history.find((entry) => entry.reference === reference);
    assert.deepEqual(pick(shown(bareRefund.reference), [...SHEET_KEYS, 'source']), {
      type: 'credit',
      source: 'refund',
      amount: 30000,
      createdAt: '2026-09-22T10:00:00.000Z',
      payment: String(payments[0]),
      balanceAfter: 89950,
    });
    assert.deepEqual(pick(shown(barePayment.reference), [...SHEET_KEYS, 'source']), {
      type: 'debit',
      source: 'extra_hours_payment',
      amount: 9950,
      createdAt: '2026-09-23T10:00:00.000Z',
      payment: String(payments[1]),
      balanceAfter: 80000,
    });
    assert.equal(res.body.balance, 80000);

    const onlyWhenWritten = Object.keys(shown(full.refund.reference)).filter(
      (key) => !(key in shown(bareRefund.reference))
    );
    diag(t, `keys a refund credit carries only when whoever saved it filled them in: ${onlyWhenWritten.join(', ')}`);
    // Reported, not asserted: what a client can do with a payment it is given only the id of
    const lookup = await api().get(`/api/payments/${full.refunded.payment}`).set('Authorization', `Bearer ${accessToken}`);
    diag(t, `GET /api/payments/<the id of a related payment> answers ${lookup.status} ${lookup.text}`);
  });

  it('lists entries of every source in date order, whatever order they were saved in, each resulting balance following from the one before', SLOW, async (t) => {
    const student = await advisingStudent();
    const wallet = await addWallet(student);
    const payment = newId();
    // In date order: 2,000.00 in, 1,500.00 out, 1,500.00 back, 250.50 taken off, 749.50 out: 1,000.00 EGP left
    const inDateOrder = [
      [{ type: 'credit', source: 'opening_balance', amount: 200000, balanceAfter: 200000 }, '2026-03-01T08:00:00.000Z'],
      [{ type: 'debit', source: 'extra_hours_payment', amount: 150000, balanceAfter: 50000, payment }, '2026-03-05T08:00:00.000Z'],
      [{ type: 'credit', source: 'refund', amount: 150000, balanceAfter: 200000, payment }, '2026-03-09T08:00:00.000Z'],
      [
        { type: 'debit', source: 'admin_adjustment', amount: 25050, balanceAfter: 174950, createdBy: actor(staff.administrator) },
        '2026-03-12T08:00:00.000Z',
      ],
      [{ type: 'debit', source: 'extra_hours_payment', amount: 74950, balanceAfter: 100000, payment: newId() }, '2026-03-20T08:00:00.000Z'],
    ];
    // Saved out of date order, so a list in insertion order would not pass
    for (const index of [2, 0, 4, 1, 3]) {
      const [fields, at] = inDateOrder[index];
      await addEntry(wallet, fields, new Date(at));
    }
    await setBalance(wallet, 100000);

    const res = await walletOf(student);

    assertOk(res);
    const dates = res.body.history.map((entry) => entry.createdAt);
    const oldestFirst = inDateOrder.map(([, at]) => at);
    const newestFirst = [...oldestFirst].reverse();
    const order = ['newest first', 'oldest first'].find(
      (name) => JSON.stringify(dates) === JSON.stringify(name === 'newest first' ? newestFirst : oldestFirst)
    );
    assert.ok(order, `the history is in neither date order: ${dates.join(', ')}`);
    diag(t, `the history is listed ${order}`);

    const read = order === 'newest first' ? [...res.body.history].reverse() : res.body.history;
    assert.deepEqual(
      read.map((entry) => [entry.source, entry.type, entry.amount, entry.balanceAfter]),
      [
        ['opening_balance', 'credit', 200000, 200000],
        ['extra_hours_payment', 'debit', 150000, 50000],
        ['refund', 'credit', 150000, 200000],
        ['admin_adjustment', 'debit', 25050, 174950],
        ['extra_hours_payment', 'debit', 74950, 100000],
      ]
    );
    assert.equal(res.body.balance, 100000);
  });
});

describe('GET /api/wallets/me: the shape of the body', () => {
  let scenario;
  let accessToken;

  before(async () => {
    const student = await advisingStudent();
    scenario = await refundThenPayment(student, staff.administrator);
    ({ accessToken } = await login(student));
  }, VERY_SLOW);

  // The sheet lists what an entry shows. Everything else a ledger document holds is bookkeeping: its
  // database id and version, the wallet and student ids, the idempotency key, and the staff account that
  // processed it.
  it('is exactly the balance, currency, status and history, each entry holding what a student is shown and nothing else', SLOW, async (t) => {
    const res = await getWallet(accessToken);

    assertOk(res);
    const allowed = new Set([...Object.keys(refundCredit(scenario)), ...Object.keys(paymentDebit(scenario))]);
    const extra = [...new Set(res.body.history.flatMap((entry) => Object.keys(entry)))].filter((key) => !allowed.has(key));
    diag(t, `keys in a history entry beyond what a student is shown: ${extra.join(', ') || '(none)'}`);
    assert.deepEqual(
      { ...res.body, history: [...res.body.history].sort(byDate) },
      {
        balance: 59950,
        currency: 'EGP',
        status: 'active',
        history: [refundCredit(scenario), paymentDebit(scenario)],
      }
    );
  });

  it('uses camelCase keys at every depth (CLAUDE.md, convention 6)', SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    // allKeys also returns the positions of array items ("0", "1"), which are not keys of the body
    const keys = [...new Set(allKeys(res.body))].filter((key) => !/^\d+$/.test(key));
    assert.ok(keys.includes('balanceAfter'), 'the entries were not walked, so nothing was checked');
    assert.deepEqual(keys.filter((key) => !CAMEL_CASE.test(key)), []);
  });

  it("does not show the student which staff account processed an entry, or the ledger's idempotency keys", SLOW, async () => {
    const res = await getWallet(accessToken);

    assertOk(res);
    const keys = allKeys(res.body);
    const admin = staff.administrator;
    const exposed = [
      ['the key "createdBy"', keys.includes('createdBy')],
      ["the administrator's account id", res.text.includes(admin.id)],
      ["the administrator's email", res.text.includes(admin.gucEmail)],
      ["the administrator's name", res.text.includes(admin.fullName)],
      ['the key "idempotencyKey"', keys.includes('idempotencyKey')],
      ['an idempotency key value', res.text.includes(`refund:${scenario.refunded.payment}`)],
    ];
    assert.deepEqual(exposed.filter(([, found]) => found).map(([what]) => what), []);
  });
});

describe('GET /api/wallets/me: only my own wallet', () => {
  let alice;
  let bob;
  let aliceToken;
  let baseline;

  before(async () => {
    alice = await refundThenPayment(await advisingStudent({ fullName: 'Alice Only' }), staff.administrator);
    // 800.00 EGP refunded and 300.00 EGP spent: Bob's balance and every one of his amounts differ from Alice's
    bob = await refundThenPayment(await advisingStudent({ fullName: 'Bob Other' }), staff.coordinator, {
      refundAmount: 80000,
      paymentAmount: 30000,
    });
    ({ accessToken: aliceToken } = await login(alice.student));
    // What Alice gets when her request names nobody: every other request of hers must get the same
    baseline = await getWallet(aliceToken);
  }, VERY_SLOW);

  const references = (res) => res.body.history.map((entry) => entry.reference).sort();

  it('gives two students each their own balance and history', SLOW, async () => {
    const theirs = await walletOf(bob.student);

    assertOk(baseline);
    assertOk(theirs);
    assert.equal(baseline.body.balance, 59950);
    assert.equal(theirs.body.balance, 50000);
    assert.deepEqual(references(baseline), [alice.refund.reference, alice.debit.reference].sort());
    assert.deepEqual(references(theirs), [bob.refund.reference, bob.debit.reference].sort());
    assert.deepEqual(theirs.body.history.map((entry) => entry.amount).sort(), [30000, 80000]);
    assertNothingOf(baseline, bob);
    assertNothingOf(theirs, alice);
  });

  it('keeps simultaneous requests apart', VERY_SLOW, async () => {
    const callers = [];
    for (let i = 1; i <= 6; i += 1) {
      const student = await advisingStudent();
      const wallet = await addWallet(student);
      const entry = await addEntry(
        wallet,
        { type: 'credit', source: 'opening_balance', amount: i * 1000, balanceAfter: i * 1000 },
        new Date(`2026-07-0${i}T12:00:00.000Z`)
      );
      callers.push({ balance: i * 1000, reference: entry.reference, token: (await login(student)).accessToken });
    }

    for (let round = 1; round <= 3; round += 1) {
      const responses = await Promise.all([getWallet(aliceToken), ...callers.map(({ token }) => getWallet(token))]);
      assert.deepEqual(responses[0].body, baseline.body, `round ${round}: Alice got another wallet`);
      responses.slice(1).forEach((res, i) => {
        assertOk(res);
        assert.equal(res.body.balance, callers[i].balance, `round ${round}: caller ${i} got another balance`);
        assert.deepEqual(references(res), [callers[i].reference], `round ${round}: caller ${i} got another history`);
      });
    }
  });

  it('ignores a query string that names another student or wallet', SLOW, async () => {
    const email = encodeURIComponent(bob.student.gucEmail);
    const queries = [
      `student=${bob.student.id}`,
      `studentId=${bob.student.id}`,
      `studentId=${encodeURIComponent(bob.student.studentId)}`,
      `id=${bob.student.id}`,
      `userId=${bob.student.id}`,
      `user=${bob.student.id}`,
      `wallet=${bob.wallet.id}`,
      `walletId=${bob.wallet.id}`,
      `_id=${bob.wallet.id}`,
      `id=${bob.wallet.id}`,
      `email=${email}`,
      `gucEmail=${email}`,
      `student=${bob.student.id}&wallet=${bob.wallet.id}&email=${email}`,
      `student=${bob.student.id}&student=${alice.student.id}`,
      'student[$ne]=x',
      'role=administrator&studentType=advising',
    ];

    for (const query of queries) {
      const res = await getWallet(aliceToken).query(query);
      assertOk(res);
      assert.deepEqual(res.body, baseline.body, `?${query} changed the wallet`);
    }
  });

  it('ignores a request body that names another student or wallet', SLOW, async () => {
    const bodies = [
      { student: bob.student.id },
      { studentId: bob.student.id },
      { wallet: bob.wallet.id },
      { walletId: bob.wallet.id },
      { id: bob.student.id, userId: bob.student.id, _id: bob.wallet.id, email: bob.student.gucEmail },
      { user: { id: bob.student.id }, student: { _id: bob.student.id, $ne: null } },
      { role: 'administrator', balance: 99999999, status: 'active', history: [] },
    ];

    for (const body of bodies) {
      const res = await getWallet(aliceToken).send(body);
      assertOk(res);
      assert.deepEqual(res.body, baseline.body, `the body ${JSON.stringify(body)} changed the wallet`);
    }
  });

  it('ignores headers, cookies and stray tokens that name another student', SLOW, async () => {
    const theirs = await login(bob.student);

    const withHeaders = await getWallet(aliceToken)
      .set('X-User-Id', bob.student.id)
      .set('X-Student-Id', bob.student.id)
      .set('X-Wallet-Id', bob.wallet.id)
      .set('X-User-Email', bob.student.gucEmail)
      .set('X-Role', 'administrator')
      .set('From', bob.student.gucEmail);
    const withCookies = await getWallet(aliceToken).set(
      'Cookie',
      `refreshToken=${theirs.refreshToken}; accessToken=${theirs.accessToken}; token=${theirs.accessToken}`
    );
    const withQueryToken = await getWallet(aliceToken).query({
      access_token: theirs.accessToken,
      token: theirs.accessToken,
    });

    for (const res of [withHeaders, withCookies, withQueryToken]) {
      assertOk(res);
      assert.deepEqual(res.body, baseline.body);
    }
  });

  it('has no path that takes a student or a wallet: each answers 404 { message: "Not Found" }', VERY_SLOW, async () => {
    const paths = [
      `/api/wallets/${bob.student.id}`,
      `/api/wallets/${bob.wallet.id}`,
      `/api/wallets/${alice.student.id}`,
      `/api/wallets/${alice.wallet.id}`,
      `/api/wallets/${encodeURIComponent(bob.student.studentId)}`,
      `/api/wallets/${encodeURIComponent(bob.student.gucEmail)}`,
      `/api/wallets/${bob.student.id}/history`,
      `/api/wallets/${bob.wallet.id}/history`,
      `/api/wallets/me/${bob.student.id}`,
      `/api/wallets/${bob.student.id}/me`,
      `/api/wallets?student=${bob.student.id}`,
      '/api/wallets',
      '/api/wallets/me/history',
      '/api/wallets/history',
      '/api/wallet/me',
      `/api/ledger?student=${bob.student.id}`,
    ];

    for (const [caller, token] of [['nobody', null], ['a student', aliceToken]]) {
      for (const path of paths) {
        const req = api().get(path);
        const res = await (token ? req.set('Authorization', `Bearer ${token}`) : req);
        assert.equal(res.status, 404, `GET ${path} as ${caller} answered ${res.status}: ${res.text}`);
        assertError(res, 404, 'Not Found');
        assertNoWallet(res);
        assertNothingOf(res, alice, bob);
      }
    }
  });

  it("rejects a token whose payload was swapped for another student's", SLOW, async () => {
    const theirs = (await login(bob.student)).accessToken;
    const [header, , signature] = aliceToken.split('.');
    const forged = `${header}.${theirs.split('.')[1]}.${signature}`;

    const res = await getWallet(forged);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoWallet(res);
    assertNothingOf(res, alice, bob);
  });
});

describe('GET /api/wallets/me: who may call it', () => {
  let scenario;
  let session;
  const valid = (options) => signAccess(scenario.student.id, { sid: session, ...options });

  before(async () => {
    scenario = await refundThenPayment(await advisingStudent({ fullName: 'Guarded Student' }), staff.administrator);
    // A hand-signed token is only accepted if it belongs to a live session
    session = await startSession(scenario.student);
  }, VERY_SLOW);

  it('lets an advising student in, with a token from login or one signed by hand', SLOW, async () => {
    const loggedIn = await walletOf(scenario.student);
    const handSigned = await getWallet(valid());

    assertOk(loggedIn);
    assertOk(handSigned);
    assert.equal(loggedIn.body.balance, 59950);
    assert.deepEqual(handSigned.body, loggedIn.body);
  });

  // The sheet names the Advising Student as the only actor, so a normal student is one of the refused
  it('refuses a normal student with 403, whether or not a wallet is stored for them', SLOW, async (t) => {
    const withWallet = await refundThenPayment(await createUser('student'), staff.administrator);
    const withoutWallet = await createUser('student');
    assert.equal(withWallet.student.studentType, 'normal');
    assert.equal(withoutWallet.studentType, 'normal');

    const responses = [await walletOf(withWallet.student), await walletOf(withoutWallet)];

    diag(
      t,
      `a normal student with a wallet gets ${responses[0].status}` +
        `${responses[0].status === 200 ? ` and a balance of ${responses[0].body.balance}` : ''}; ` +
        `a normal student without one gets ${responses[1].status} ${responses[1].text}`
    );
    assert.deepEqual(responses.map((res) => res.status), [403, 403]);
    for (const res of responses) {
      assertError(res, 403);
      assertNoWallet(res);
      assertNothingOf(res, withWallet);
    }
  });

  for (const role of STAFF_ROLES) {
    it(`refuses ${/^[aeiou]/.test(role) ? 'an' : 'a'} ${role} with 403 { message: "Forbidden" }, even when a wallet is stored under their account`, SLOW, async () => {
      const user = await createUser(role);
      const without = await walletOf(user);
      assertError(without, 403, 'Forbidden');
      assertNoWallet(without);

      // Nothing in the models stops a wallet from pointing at a staff account
      const wallet = await addWallet(user);
      const entry = await addEntry(
        wallet,
        { type: 'credit', source: 'opening_balance', amount: 77700, balanceAfter: 77700 },
        new Date('2026-06-01T08:00:00.000Z')
      );
      const res = await walletOf(user);

      assertError(res, 403, 'Forbidden');
      assertNoWallet(res);
      assert.equal(res.text.includes(entry.reference), false, 'the entry is in the response');
      assert.equal(res.text.includes('77700'), false, 'the balance is in the response');
    });
  }

  describe('answers 401 { message } for', () => {
    // Headers are built when the test runs, once the account and its session exist
    const rejected = [
      ['no Authorization header', () => null],
      ['an empty Authorization header', () => ''],
      ['the Bearer scheme with no token', () => 'Bearer'],
      ['a garbage token', () => 'Bearer not-a-real-token'],
      ['a valid token sent under the Basic scheme', () => `Basic ${valid()}`],
      ['a valid token sent with no scheme', () => valid()],
      ['a token signed with a different secret', () => `Bearer ${valid({ secret: 'a-different-secret' })}`],
      ['a valid token with its signature cut off', () => `Bearer ${valid().split('.').slice(0, 2).join('.')}.`],
      ['a token that expired 90 seconds ago', () => `Bearer ${valid({ expiresIn: -90 })}`],
      ['a token that names no session', () => `Bearer ${signAccess(scenario.student.id)}`],
      ['a token for an account that does not exist', () => `Bearer ${signAccess(newId(), { sid: session })}`],
    ];

    for (const [name, header] of rejected) {
      it(name, SLOW, async () => {
        const value = header();
        const req = api().get(WALLET);
        const res = await (value === null ? req : req.set('Authorization', value));
        assertError(res, 401, UNAUTHENTICATED);
        assertNoWallet(res);
        assertNothingOf(res, scenario);
      });
    }

    it('a valid token sent anywhere but the Authorization header', SLOW, async () => {
      const token = valid();
      const inQuery = await api().get(WALLET).query({ access_token: token, token });
      const inCookie = await api().get(WALLET).set('Cookie', `accessToken=${token}; token=${token}`);
      const inBody = await api().get(WALLET).send({ accessToken: token, token });
      for (const res of [inQuery, inCookie, inBody]) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoWallet(res);
        assertNothingOf(res, scenario);
      }
    });

    it('a refresh token presented as the access token, or sent as the cookie alone', SLOW, async () => {
      const { refreshToken } = await login(scenario.student);
      for (const res of [
        await getWallet(refreshToken),
        await api().get(WALLET).set('Cookie', `refreshToken=${refreshToken}`),
      ]) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoWallet(res);
      }
    });

    it('a HEAD request without a token', SLOW, async () => {
      assert.equal((await api().head(WALLET)).status, 401);
    });
  });

  it('rejects the token on the very next request after logout', SLOW, async () => {
    const { accessToken, refreshToken } = await login(scenario.student);
    assert.equal((await getWallet(accessToken)).status, 200);

    assert.equal((await logoutWith(refreshToken)).status, 204);
    const res = await getWallet(accessToken);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoWallet(res);
    assertNothingOf(res, scenario);
  });

  it('rejects a still-valid token as soon as the student is deactivated, and accepts it again once reactivated', SLOW, async () => {
    const mine = await refundThenPayment(await advisingStudent(), staff.administrator);
    const { accessToken } = await login(mine.student);
    assert.equal((await getWallet(accessToken)).status, 200);

    await updateUser(mine.student, { isActive: false });
    const res = await getWallet(accessToken);

    assertError(res, 401, UNAUTHENTICATED);
    assertNoWallet(res);
    assertNothingOf(res, mine);

    await updateUser(mine.student, { isActive: true });
    const again = await getWallet(accessToken);
    assertOk(again);
    assert.equal(again.body.balance, 59950);
  });
});

describe('GET /api/wallets/me: viewing changes nothing', () => {
  it('sends only reads to the database, for an allowed and for a refused caller, and leaves the wallet and its ledger as stored', SLOW, async () => {
    const { student } = await refundThenPayment(await advisingStudent(), staff.administrator);
    const { accessToken } = await login(student);
    // Logging in writes a session, so every token is fetched before the writes are counted
    const advisorToken = (await login(staff.advisor)).accessToken;
    const before = await stored(student);
    assert.equal(before.entries.length, 2, 'the fixture has no ledger that could change');
    const reads = ['find', 'aggregate', 'count', 'distinct', 'getMore'];
    const writes = () =>
      Object.fromEntries(
        Object.entries(commandsByDatabase()[TEST_DB_NAME] ?? {}).filter(([name]) => !reads.includes(name))
      );
    const finds = () => commandsByDatabase()[TEST_DB_NAME]?.find ?? 0;

    const writesBefore = writes();
    const findsBefore = finds();
    const res = await getWallet(accessToken);
    const refused = await getWallet(advisorToken);
    const anonymous = await api().get(WALLET);

    assertOk(res);
    assertError(refused, 403, 'Forbidden');
    assertError(anonymous, 401, UNAUTHENTICATED);
    assert.ok(finds() > findsBefore, 'no read was recorded, so the command log is not working');
    assert.deepEqual(writes(), writesBefore);
    assert.deepEqual(await stored(student), before);
    assert.equal(outbox.length, 0, 'an email was sent');
  });

  it('answers POST, PUT, PATCH and DELETE with 404 { message: "Not Found" } and changes nothing', VERY_SLOW, async () => {
    const { student } = await refundThenPayment(await advisingStudent(), staff.administrator);
    const { accessToken } = await login(student);
    const before = await stored(student);
    const changes = { balance: 99999999, status: 'frozen', currency: 'USD', history: [], amount: 5000, type: 'credit' };

    for (const method of ['post', 'put', 'patch', 'delete']) {
      const anonymous = await api()[method](WALLET);
      const loggedIn = await api()[method](WALLET).set('Authorization', `Bearer ${accessToken}`);
      const withBody = await api()[method](WALLET).set('Authorization', `Bearer ${accessToken}`).send(changes);
      for (const res of [anonymous, loggedIn, withBody]) {
        assert.equal(res.status, 404, `${method.toUpperCase()} answered ${res.status}: ${res.text}`);
        assertError(res, 404, 'Not Found');
        assertNoWallet(res);
      }
    }

    assert.deepEqual(await stored(student), before);
    const after = await getWallet(accessToken);
    assertOk(after);
    assert.equal(after.body.balance, 59950);
    assert.equal(after.body.history.length, 2);
  });

  it('never answers a conditional request with a stale 304 once the balance changed', SLOW, async (t) => {
    const { student, wallet } = await refundThenPayment(await advisingStudent(), staff.administrator);
    const { accessToken } = await login(student);
    const first = await getWallet(accessToken);
    assertOk(first);
    const { etag } = first.headers;
    diag(t, `ETag: ${etag ?? '(not set)'}; Cache-Control: ${first.headers['cache-control'] ?? '(not set)'}`);
    if (!etag) return;

    const unchanged = await getWallet(accessToken).set('If-None-Match', etag);
    diag(t, `If-None-Match with the current ETag answers ${unchanged.status}`);
    assert.ok([200, 304].includes(unchanged.status), `an unchanged wallet answered ${unchanged.status}`);

    await addEntry(
      wallet,
      { type: 'credit', source: 'refund', amount: 40050, balanceAfter: 100000, payment: newId() },
      new Date('2026-09-25T08:00:00.000Z')
    );
    const afterEntry = await getWallet(accessToken).set('If-None-Match', etag);

    assert.equal(afterEntry.status, 200, 'a changed wallet was answered from the cache');
    assert.equal(afterEntry.body.balance, 100000);
    assert.equal(afterEntry.body.history.length, 3);
  });
});

describe('GET /api/wallets/me: cases the sheet does not settle', () => {
  it('answers a student who has no wallet with either an empty wallet or 404 { message } (which one is reported)', SLOW, async (t) => {
    const student = await advisingStudent();

    const res = await walletOf(student);

    diag(t, `an advising student with no wallet gets ${res.status} ${res.text}`);
    if (res.status === 200) {
      assert.deepEqual(res.body, { balance: 0, currency: 'EGP', status: 'active', history: [] });
    } else {
      assertError(res, 404);
      assertNoWallet(res);
    }
  });

  it('words that 404, if it is one, without leading or trailing whitespace', SLOW, async () => {
    const res = await walletOf(await advisingStudent());
    if (res.status !== 404) return;

    assertError(res, 404);
    assert.equal(
      res.body.message,
      res.body.message.trim(),
      `the message is ${JSON.stringify(res.body.message)}`
    );
  });

  it('answers a wallet that has no entries with a zero balance and an empty history', SLOW, async () => {
    const student = await advisingStudent();
    await addWallet(student);

    const res = await walletOf(student);

    assertOk(res);
    assert.deepEqual(res.body, { balance: 0, currency: 'EGP', status: 'active', history: [] });
  });

  it('answers a frozen wallet either by saying it is frozen or with an error (which one is reported)', SLOW, async (t) => {
    const student = await advisingStudent();
    const wallet = await addWallet(student, { status: 'frozen' });
    await addEntry(
      wallet,
      { type: 'credit', source: 'refund', amount: 150000, balanceAfter: 150000, payment: newId() },
      REFUNDED_AT
    );

    const res = await walletOf(student);

    if (res.status === 200) {
      diag(
        t,
        `a frozen wallet answers 200 with status ${JSON.stringify(res.body.status)}, balance ${res.body.balance} ` +
          `and ${res.body.history?.length} history entries`
      );
      assert.equal(res.body.status, 'frozen', 'nothing in the body says the wallet is frozen');
    } else {
      diag(t, `a frozen wallet answers ${res.status} ${res.text}`);
      assertError(res, res.status);
      assert.ok(res.status >= 400 && res.status < 500, `a frozen wallet answered ${res.status}`);
    }
  });

  it('answers for a wallet with 2,500 entries (how many come back, how large and how fast is reported)', VERY_SLOW, async (t) => {
    const COUNT = 2500;
    const student = await advisingStudent();
    const wallet = await addWallet(student);
    const firstMinute = Date.UTC(2026, 0, 1);
    const entries = [];
    let balance = 0;
    // One a minute from 1 January 2026: a refund of 10.00 EGP, then a payment of 4.00 EGP, 1,250 times over
    for (let i = 0; i < COUNT; i += 1) {
      const credit = i % 2 === 0;
      balance += credit ? 1000 : -400;
      entries.push({
        reference: nextReference('LED'),
        wallet: wallet._id,
        student: student._id,
        type: credit ? 'credit' : 'debit',
        source: credit ? 'refund' : 'extra_hours_payment',
        amount: credit ? 1000 : 400,
        balanceAfter: balance,
        payment: newId(),
        createdAt: new Date(firstMinute + i * 60_000),
      });
    }
    assertTestDb();
    await LedgerEntry.insertMany(entries);
    // 1,250 × (10.00 − 4.00) EGP = 7,500.00 EGP
    await setBalance(wallet, 750000);
    const { accessToken } = await login(student);

    const started = performance.now();
    const res = await getWallet(accessToken);
    const elapsed = Math.round(performance.now() - started);

    assertOk(res);
    assert.equal(res.body.balance, 750000);
    assert.ok(Array.isArray(res.body.history) && res.body.history.length > 0, 'the history is empty');
    diag(
      t,
      `a wallet with ${COUNT} entries answers with ${res.body.history.length} of them, ` +
        `${Math.round(res.text.length / 1024)} KB, in ${elapsed} ms`
    );
    // Whatever part of the history is sent, the newest entry is in it and the part is in date order
    const dates = res.body.history.map((entry) => entry.createdAt);
    const newest = res.body.history.find((entry) => entry.createdAt === '2026-01-02T17:39:00.000Z');
    assert.ok(newest, 'the newest entry is not in the history');
    assert.equal(newest.balanceAfter, 750000);
    const sorted = [...dates].sort();
    assert.ok(
      JSON.stringify(dates) === JSON.stringify(sorted) || JSON.stringify(dates) === JSON.stringify(sorted.reverse()),
      'the history is in neither date order'
    );
    assert.equal(new Set(res.body.history.map((entry) => entry.reference)).size, res.body.history.length);

    const paged = await getWallet(accessToken).query({ page: 2, limit: 10 });
    diag(t, `with ?page=2&limit=10 it answers ${paged.status} with ${paged.body.history?.length} entries`);
  });

  // Dates are stored to the millisecond, so entries saved close together can share one. The list must
  // still read as a running balance, from whichever end the API starts.
  it('lists entries stamped with the same instant so that each resulting balance still follows from the one before', SLOW, async (t) => {
    const student = await advisingStudent();
    const wallet = await addWallet(student);
    const sameInstant = new Date('2026-08-01T12:00:00.000Z');
    await addEntry(
      wallet,
      { type: 'credit', source: 'opening_balance', amount: 100000, balanceAfter: 100000 },
      new Date('2026-08-01T10:00:00.000Z')
    );
    await addEntry(wallet, { type: 'credit', source: 'refund', amount: 50000, balanceAfter: 150000, payment: newId() }, sameInstant);
    await addEntry(
      wallet,
      { type: 'debit', source: 'extra_hours_payment', amount: 20000, balanceAfter: 130000, payment: newId() },
      sameInstant
    );
    await addEntry(wallet, { type: 'credit', source: 'refund', amount: 5000, balanceAfter: 135000, payment: newId() }, sameInstant);
    await addEntry(
      wallet,
      { type: 'debit', source: 'extra_hours_payment', amount: 35000, balanceAfter: 100000, payment: newId() },
      new Date('2026-08-02T09:00:00.000Z')
    );
    // Reported, not asserted: one way entries come to share an instant without anyone choosing their dates
    const other = await advisingStudent();
    const otherWallet = await addWallet(other);
    assertTestDb();
    const together = await LedgerEntry.insertMany(
      [1000, 2000, 3000].map((balanceAfter) => ({
        reference: nextReference('LED'),
        wallet: otherWallet._id,
        student: other._id,
        type: 'credit',
        source: 'refund',
        amount: 1000,
        balanceAfter,
        payment: newId(),
      }))
    );
    const instants = new Set(together.map((entry) => entry.createdAt.getTime())).size;
    diag(t, `three entries saved by one insertMany, with no date given, were stamped with ${instants} distinct instant(s)`);

    const res = await walletOf(student);

    assertOk(res);
    assert.equal(res.body.history.length, 5);
    const newestFirst = res.body.history[0].createdAt > res.body.history.at(-1).createdAt;
    const read = newestFirst ? [...res.body.history].reverse() : res.body.history;
    diag(
      t,
      `read from the oldest end, the resulting balances of three same-instant entries come out as ` +
        `${read.map((entry) => entry.balanceAfter).join(', ')}`
    );
    assert.deepEqual(
      read.map((entry) => entry.balanceAfter),
      [100000, 150000, 130000, 135000, 100000]
    );
    assert.equal(res.body.balance, 100000);
  });

  it('answers when the stored balance and the newest entry disagree (which balance is sent is reported, not asserted)', SLOW, async (t) => {
    const student = await advisingStudent();
    const wallet = await addWallet(student);
    await addEntry(
      wallet,
      { type: 'credit', source: 'refund', amount: 150000, balanceAfter: 150000, payment: newId() },
      REFUNDED_AT
    );
    // The stored balance moves without a ledger entry: something the application must never do
    await setBalance(wallet, 175000);

    const res = await walletOf(student);

    assertOk(res);
    diag(
      t,
      `stored balance 175000, newest entry's resulting balance 150000: the body says balance ` +
        `${res.body.balance} next to an entry with balanceAfter ${res.body.history?.[0]?.balanceAfter}`
    );
  });
});

describe('database safety, checked last', () => {
  it('sent every command of the run to Timeplex_test', () => {
    const commands = commandsByDatabase();
    assert.ok(commands.Timeplex_test?.insert > 0, 'no write was recorded, so the command log is not working');
    // admin only ever receives the driver's own session housekeeping, never data commands
    const others = Object.keys(commands).filter((name) => name !== 'Timeplex_test' && name !== 'admin');
    assert.deepEqual(others, []);
  });

  it('sent no email', () => {
    assert.equal(outbox.length, 0);
  });
});
