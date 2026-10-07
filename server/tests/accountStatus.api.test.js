// API tests for requirement 10 (Administrator only: activate or deactivate a user account), run
// against Timeplex_test. The endpoint is PATCH /api/users/:id/status with the body { isActive }.
// The sheet's note is tested clause by clause: deactivation prevents login (the login itself, the
// refresh token and the access token), and it deletes nothing (the account and every document that
// points at it are compared before and after).
// The endpoint is not described in DOCUMENTATION.md. Error bodies are checked in full against
// section 1.2; the success body is checked only for what CLAUDE.md and section 1 demand of it.
// Where the sheet does not settle a case, the test reports what happens (lines starting "REQ10")
// and asserts only that the outcome is consistent.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import Otp from '../src/modules/auth/otp.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import Wallet from '../src/modules/wallet/wallet.model.js';
import LedgerEntry from '../src/modules/wallet/ledgerEntry.model.js';
import FinancialRecord from '../src/modules/payments/financialRecord.model.js';
import Payment from '../src/modules/payments/payment.model.js';
import DeferredCharge from '../src/modules/payments/deferredCharge.model.js';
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
  PASSWORD,
  allKeys,
  api,
  assertError,
  createUser,
  login,
  logoutWith,
  me,
  refreshCookie,
  refreshWith,
  signAccess,
  startSession,
  storedUser,
  tokenRows,
  updateUser,
} from './helpers/authFixtures.js';
import { emailsTo, mockResend, outbox } from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const LOGIN = '/api/auth/login';
const ME = '/api/auth/me';
const PROFILE = '/api/users/me/profile';
const NOTIFICATIONS = '/api/notifications';
const WALLET = '/api/wallets/me';

// Routes every role may call: each must refuse a deactivated account
const PROTECTED = [ME, PROFILE, NOTIFICATIONS];

// The five actors of the requirements sheet; the database has four roles
const KINDS = [
  { name: 'a normal student', role: 'student', overrides: { studentType: 'normal' } },
  { name: 'an advising student', role: 'student', overrides: { studentType: 'advising' } },
  { name: 'an advisor', role: 'advisor', overrides: {} },
  { name: 'a coordinator', role: 'coordinator', overrides: {} },
  { name: 'an administrator', role: 'administrator', overrides: {} },
];
const NOT_ADMINISTRATORS = KINDS.filter((kind) => kind.role !== 'administrator');
const ADVISING_STUDENT = KINDS[1];
const ADVISOR = KINDS[2];

const make = (kind, extra = {}) => createUser(kind.role, { ...kind.overrides, ...extra });

const oid = () => new mongoose.Types.ObjectId();

const bearer = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);

const get = (path, token) => bearer(api().get(path), token);

const statusPath = (id) => `/api/users/${id}/status`;

// The request under test; body undefined sends no body at all
const setStatus = (id, body, token) => {
  const req = bearer(api().patch(statusPath(id)), token);
  return body === undefined ? req : req.send(body);
};

const sendLogin = (user, password = PASSWORD) =>
  api().post(LOGIN).send({ email: user.gucEmail, password });

const isActive = async (user) => (await storedUser(user)).isActive;

// What login and /me return for an account, written out from DOCUMENTATION.md section 2.1
const sessionUser = (user) => ({ id: user.id, name: user.fullName, email: user.gucEmail, role: user.role });

// A new administrator with an access token
async function newAdmin() {
  const user = await createUser('administrator');
  return { user, token: (await login(user)).accessToken };
}

// Accounts no test changes: the administrator who sends the requests, and the staff that other
// accounts' history names. A test that changes an administrator makes its own with newAdmin().
const shared = {};

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
}

// The distinct keys of a body at any depth; allKeys also yields the positions of array items
const keysOf = (body) => [...new Set(allKeys(body))].filter((key) => !/^\d+$/.test(key));

// The success body, as far as the conventions pin it down: one key, the account in the path, its new status
function assertStatusBody(res, target, expected) {
  assertOk(res);
  assert.deepEqual(Object.keys(res.body), ['user']);
  assert.equal(res.body.user.isActive, expected, 'the body does not show the new status');
  assert.ok(res.text.includes(target.id), 'the body does not name the account in the path');
}

// ---------------------------------------------------------------------------------------------
// History fixtures: documents in every collection that points at a user

// The scheduling modules are not built yet. The student list finds their collections by model
// name, so these stand-ins (registered at import time, in this process only) play the schedule.
function standIn(name) {
  if (mongoose.models[name]) return mongoose.models[name];
  const schema = new mongoose.Schema(
    { student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, status: String },
    { timestamps: true }
  );
  return mongoose.model(name, schema);
}
const Schedule = standIn('Schedule');
const SwapRequest = standIn('SwapRequest');

const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours) => new Date(Date.now() - hours * HOUR);

let serial = 0;
const reference = (prefix) => `${prefix}-T${String((serial += 1)).padStart(5, '0')}`;

// Who performed an action, as the payment and wallet models copy it into their rows
const actor = (user) => ({ userId: user._id, name: user.fullName, email: user.gucEmail, role: user.role });

async function addNotifications(user) {
  assertTestDb();
  await Notification.create({
    user: user._id,
    title: 'Schedule published',
    message: 'Your schedule is ready',
    read: true,
    createdAt: hoursAgo(5),
  });
  await Notification.create({
    user: user._id,
    title: 'Reminder',
    message: 'Review your schedule',
    createdAt: hoursAgo(4),
  });
}

// Inserted through the driver with explicit timestamps, as the scheduling modules' rows would be
async function addScheduleRow(model, student, status) {
  assertTestDb();
  const at = hoursAgo(6);
  await model.collection.insertOne({ student: student._id, status, createdAt: at, updatedAt: at });
}

// A wallet with three ledger entries, a paid bill with its payment and a bill deferred to an
// installment. The administrator is recorded as the one who adjusted the wallet and moved the bill.
async function addMoneyTrail(student, administrator) {
  assertTestDb();
  const item = { course: oid(), courseCode: 'CSEN701', creditHours: 4, pricePerHour: 150000, subtotal: 600000 };
  const bill = await FinancialRecord.create({
    reference: reference('FIN'),
    extraHoursRequest: oid(),
    student: student._id,
    items: [item],
    totalAmount: 600000,
    settlementOption: 'pay_now',
    status: 'paid',
    statusHistory: [{ from: 'awaiting_payment', to: 'paid', actor: actor(student), at: hoursAgo(2) }],
  });
  const payment = await Payment.create({
    reference: reference('PAY'),
    financialRecord: bill._id,
    student: student._id,
    method: 'wallet',
    amount: 600000,
    status: 'paid',
    paidAt: hoursAgo(2),
  });
  const deferredBill = await FinancialRecord.create({
    reference: reference('FIN'),
    extraHoursRequest: oid(),
    student: student._id,
    items: [{ ...item, course: oid(), courseCode: 'CSEN702', creditHours: 2, subtotal: 300000 }],
    totalAmount: 300000,
    settlementOption: 'next_installment',
    status: 'deferred',
    statusHistory: [
      { from: 'awaiting_payment_choice', to: 'deferred', actor: actor(administrator), at: hoursAgo(1) },
    ],
  });
  await DeferredCharge.create({
    reference: reference('DEF'),
    financialRecord: deferredBill._id,
    student: student._id,
    amount: 300000,
    installmentLabel: 'Spring 2027',
  });
  const wallet = await Wallet.create({ student: student._id, balance: 650000 });
  const entry = { wallet: wallet._id, student: student._id };
  await LedgerEntry.create({
    ...entry,
    reference: reference('WTX'),
    type: 'credit',
    amount: 1000000,
    balanceAfter: 1000000,
    source: 'opening_balance',
    createdAt: hoursAgo(3),
  });
  await LedgerEntry.create({
    ...entry,
    reference: reference('WTX'),
    type: 'debit',
    amount: 600000,
    balanceAfter: 400000,
    source: 'extra_hours_payment',
    payment: payment._id,
    paymentReference: payment.reference,
    financialRecord: bill._id,
    createdAt: hoursAgo(2),
  });
  await LedgerEntry.create({
    ...entry,
    reference: reference('WTX'),
    type: 'credit',
    amount: 250000,
    balanceAfter: 650000,
    source: 'admin_adjustment',
    description: 'Correction',
    createdBy: actor(administrator),
    createdAt: hoursAgo(1),
  });
}

// An account of the given kind with the history the sheet names, stored the way the modules store it:
// - a student has an advisor assignment and its log, a schedule, a money trail and notifications;
// - an advisor, a coordinator and an administrator are named by a student's records: as the assigned
//   advisor, as the coordinator who assigned one, as the administrator who adjusted a wallet.
async function accountWithHistory(kind) {
  const { advisor, coordinator } = shared;
  const administrator = shared.admin.user;
  let target;
  if (kind.role === 'student') {
    const advising = kind.overrides.studentType === 'advising';
    target = await make(
      kind,
      advising
        ? { assignedAdvisor: advisor._id, advisorHistory: [{ advisor: advisor._id, assignedBy: coordinator._id }] }
        : {}
    );
    await addScheduleRow(Schedule, target, advising ? 'Processed' : 'Assigned');
    if (!advising) await addScheduleRow(SwapRequest, target, 'Completed');
    await addMoneyTrail(target, administrator);
  } else {
    target = await make(kind, kind.role === 'advisor' ? { inAdvisingSystem: true } : {});
    const assigned = kind.role === 'advisor' ? target : advisor;
    const student = await createUser('student', {
      studentType: 'advising',
      assignedAdvisor: assigned._id,
      advisorHistory: [
        { advisor: advisor._id, assignedBy: coordinator._id },
        { advisor: assigned._id, assignedBy: (kind.role === 'coordinator' ? target : coordinator)._id },
      ],
    });
    await addScheduleRow(Schedule, student, 'Draft');
    await addMoneyTrail(student, kind.role === 'administrator' ? target : administrator);
  }
  await addNotifications(target);
  return target;
}

// Every document of the test database as plain JSON (ids and dates as strings), by collection
async function snapshot() {
  assertTestDb();
  const state = {};
  for (const collection of await mongoose.connection.db.collections()) {
    if (collection.collectionName === 'testRunMarker') continue;
    const docs = await collection.find({}).sort({ _id: 1 }).toArray();
    state[collection.collectionName] = JSON.parse(JSON.stringify(docs));
  }
  return state;
}

const USERS = User.collection.collectionName;
const SESSIONS = RefreshToken.collection.collectionName;

// How many documents, other than the account's own, carry the account's id
function referencesTo(state, user) {
  let count = 0;
  for (const [name, docs] of Object.entries(state)) {
    for (const doc of docs) {
      if (name === USERS && doc._id === user.id) continue;
      if (JSON.stringify(doc).includes(user.id)) count += 1;
    }
  }
  return count;
}

// "Without deleting history": every document that existed before is still there and identical,
// except that each changed account has the given status (its updatedAt may move). The changed
// accounts' own session rows are left out: whether a deactivation ends sessions is not settled by
// the sheet, so the caller reports them. Returns what was added, which the sheet does not forbid.
function assertHistoryKept(before, afterwards, changed) {
  const status = new Map(changed.map(([user, active]) => [user.id, active]));
  const added = [];
  for (const [name, docs] of Object.entries(afterwards)) {
    const known = new Set((before[name] ?? []).map((doc) => doc._id));
    for (const doc of docs) if (!known.has(doc._id)) added.push(`${name} ${doc._id}`);
  }
  for (const [name, docs] of Object.entries(before)) {
    const current = new Map((afterwards[name] ?? []).map((doc) => [doc._id, doc]));
    for (const doc of docs) {
      if (name === SESSIONS && status.has(doc.user)) continue;
      const label = `${name} ${doc._id}`;
      const now = current.get(doc._id);
      assert.ok(now, `${label} was deleted`);
      if (name === USERS && status.has(doc._id)) {
        const expected = { ...doc, isActive: status.get(doc._id), updatedAt: now.updatedAt };
        assert.deepEqual({ [label]: now }, { [label]: expected });
      } else {
        assert.deepEqual({ [label]: now }, { [label]: doc });
      }
    }
  }
  return added;
}

// The account's own session rows: how many there are and how many are revoked
function sessionsOf(state, user) {
  const rows = (state[SESSIONS] ?? []).filter((row) => row.user === user.id);
  return `${rows.length} row(s), ${rows.filter((row) => row.revokedAt).length} revoked`;
}

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  shared.admin = await newAdmin();
  shared.advisor = await createUser('advisor', { inAdvisingSystem: true });
  shared.coordinator = await createUser('coordinator');
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('PATCH /api/users/:id/status: an administrator deactivates and reactivates', () => {
  for (const kind of KINDS) {
    it(`deactivates ${kind.name}: 200, and the account is stored as inactive`, SLOW, async () => {
      const { admin } = shared;
      const target = await make(kind);
      assert.equal(await isActive(target), true, 'the fixture is not active to begin with');

      const res = await setStatus(target.id, { isActive: false }, admin.token);

      assertStatusBody(res, target, false);
      assert.equal(await isActive(target), false);
    });

    it(`activates ${kind.name} that was deactivated: 200, and the account is stored as active`, SLOW, async () => {
      const { admin } = shared;
      const target = await make(kind, { isActive: false });
      assert.equal(await isActive(target), false, 'the fixture is not deactivated to begin with');

      const res = await setStatus(target.id, { isActive: true }, admin.token);

      assertStatusBody(res, target, true);
      assert.equal(await isActive(target), true);
    });
  }

  it('changes the account named in the path, never one named in the query, a header or the body', SLOW, async () => {
    const { admin } = shared;
    const target = await createUser('student');
    const bystander = await createUser('student');
    const before = await snapshot();

    const res = await bearer(api().patch(statusPath(target.id)), admin.token)
      .query({ id: bystander.id, userId: bystander.id })
      .set('X-User-Id', bystander.id)
      .send({
        isActive: false,
        id: bystander.id,
        _id: bystander.id,
        userId: bystander.id,
        user: { id: bystander.id },
        gucEmail: bystander.gucEmail,
      });

    assertStatusBody(res, target, false);
    assertHistoryKept(before, await snapshot(), [[target, false]]);
    assert.equal(await isActive(bystander), true);
    assert.equal(await isActive(admin.user), true);
  });

  it('changes the status and nothing else, whatever other fields the body carries', SLOW, async () => {
    const { admin } = shared;
    const target = await createUser('student', { major: 'CSEN', currentSemester: 5 });
    const before = await snapshot();

    const res = await setStatus(
      target.id,
      {
        isActive: false,
        role: 'administrator',
        password: 'Replaced-Pass-99!',
        fullName: 'Renamed By Body',
        gucEmail: 'renamed.by.body@guc.edu.eg',
        studentId: '00-0000',
        studentType: 'advising',
        major: 'CHANGED',
        currentSemester: 1,
        academicStanding: 'probation',
        assignedAdvisor: admin.user.id,
        advisorHistory: [],
        inAdvisingSystem: true,
        createdAt: '2000-01-01T00:00:00.000Z',
        __v: 99,
        $set: { role: 'administrator' },
      },
      admin.token
    );

    assertStatusBody(res, target, false);
    // The snapshot holds the stored record, password hash included
    assertHistoryKept(before, await snapshot(), [[target, false]]);
    assertOk(await setStatus(target.id, { isActive: true }, admin.token));
    assert.equal((await sendLogin(target)).status, 200, 'the original password no longer works');
    assertError(await sendLogin(target, 'Replaced-Pass-99!'), 401, 'Invalid email or password');
  });

  it('deactivates an account whose stored record is incomplete', SLOW, async (t) => {
    const { admin } = shared;
    const target = await createUser('student');
    // The model requires these two, so only data written around it (an import, an update query) lacks them
    await updateUser(target, { $unset: { major: 1, academicStanding: 1 } });
    const session = await login(target);

    const res = await setStatus(target.id, { isActive: false }, admin.token);
    t.diagnostic(`REQ10 deactivating a student record without major and academicStanding answers ${res.status}: ${res.text}`);

    // The request is valid and the account exists, so the administrator has to be able to lock it
    assertStatusBody(res, target, false);
    assert.equal(await isActive(target), false);
    assertError(await me(session.accessToken), 401, 'Not authenticated');
  });
});

describe('PATCH /api/users/:id/status: only an administrator', () => {
  it('answers 401 { message } without a valid access token and changes nothing', SLOW, async () => {
    const admin = await createUser('administrator');
    const target = await createUser('student');
    const loggedOut = await login(admin);
    assert.equal((await logoutWith(loggedOut.refreshToken)).status, 204);
    // A hand-signed token is only accepted if it belongs to a live session
    const session = await startSession(admin);
    const path = statusPath(target.id);
    const body = { isActive: false };
    const before = await snapshot();

    const rejected = [
      ['no Authorization header', () => setStatus(target.id, body), 'Not authenticated'],
      ['a garbage token', () => setStatus(target.id, body, 'not-a-real-token'), 'Invalid token'],
      [
        'a token signed with a different secret',
        () => setStatus(target.id, body, signAccess(admin.id, { sid: session, secret: 'a-different-secret' })),
        'Invalid token',
      ],
      [
        'a token that expired 90 seconds ago',
        () => setStatus(target.id, body, signAccess(admin.id, { sid: session, expiresIn: -90 })),
        'Token expired',
      ],
      ['the token of a session that logged out', () => setStatus(target.id, body, loggedOut.accessToken), 'Not authenticated'],
      [
        'a valid token sent under the Basic scheme',
        () => api().patch(path).set('Authorization', `Basic ${signAccess(admin.id, { sid: session })}`).send(body),
        'Not authenticated',
      ],
      [
        'a valid token sent in the body and the query only',
        () => {
          const token = signAccess(admin.id, { sid: session });
          return api().patch(path).query({ access_token: token }).send({ ...body, accessToken: token, token });
        },
        'Not authenticated',
      ],
      [
        "the old mock header that names an administrator's id",
        () => api().patch(path).set('x-mock-user-id', admin.id).send(body),
        'Not authenticated',
      ],
    ];
    for (const [name, send, message] of rejected) {
      const res = await send();
      assert.equal(res.status, 401, `${name} answered ${res.status}: ${res.text}`);
      assertError(res, 401, message);
    }

    assert.deepEqual(await snapshot(), before);
    // The control: the same request with a good token goes through, so the refusals were about the token
    assertOk(await setStatus(target.id, body, signAccess(admin.id, { sid: session })));
    assert.equal(await isActive(target), false);
  });

  for (const kind of NOT_ADMINISTRATORS) {
    it(`answers 403 { message: "Forbidden" } to ${kind.name}, whatever they ask for, and changes nothing`, SLOW, async () => {
      const caller = await make(kind);
      const other = await createUser('advisor');
      const administrator = shared.admin.user;
      const deactivated = await createUser('coordinator', { isActive: false });
      const { accessToken } = await login(caller);
      const off = { isActive: false };
      const before = await snapshot();

      const attempts = [
        ['deactivating another account', () => setStatus(other.id, off, accessToken)],
        ['deactivating an administrator', () => setStatus(administrator.id, off, accessToken)],
        ['deactivating their own account', () => setStatus(caller.id, off, accessToken)],
        ['activating their own account', () => setStatus(caller.id, { isActive: true }, accessToken)],
        ['reactivating a deactivated account', () => setStatus(deactivated.id, { isActive: true }, accessToken)],
        // The role is checked before anything else, so the answer does not show which ids exist
        ['an id that matches no account', () => setStatus(oid(), off, accessToken)],
        ['an id that is not a database id', () => setStatus('not-an-id', off, accessToken)],
        ['a body that would fail validation', () => setStatus(other.id, {}, accessToken)],
        ['no body', () => setStatus(other.id, undefined, accessToken)],
        ['a body that claims the role', () => setStatus(other.id, { ...off, role: 'administrator' }, accessToken)],
        [
          'headers and a query that claim the role',
          () =>
            bearer(api().patch(statusPath(other.id)), accessToken)
              .query({ role: 'administrator', userId: administrator.id })
              .set('X-Role', 'administrator')
              .set('X-User-Id', administrator.id)
              .set('x-mock-user-id', administrator.id)
              .send(off),
        ],
      ];
      for (const [name, send] of attempts) {
        const res = await send();
        assert.equal(res.status, 403, `${name} answered ${res.status}: ${res.text}`);
        assertError(res, 403, 'Forbidden');
      }

      assert.deepEqual(await snapshot(), before);
    });
  }

  it("follows the caller's current role, not the role they had when the token was issued", SLOW, async () => {
    const demoted = await newAdmin();
    const promoted = await createUser('coordinator');
    const promotedToken = (await login(promoted)).accessToken;
    const target = await createUser('student');
    assertError(await setStatus(target.id, { isActive: false }, promotedToken), 403, 'Forbidden');

    // Update queries on purpose: there is no endpoint that changes a role
    await updateUser(demoted.user, { role: 'coordinator' });
    await updateUser(promoted, { role: 'administrator' });

    assertError(await setStatus(target.id, { isActive: false }, demoted.token), 403, 'Forbidden');
    assert.equal(await isActive(target), true);
    assertStatusBody(await setStatus(target.id, { isActive: false }, promotedToken), target, false);
    assert.equal(await isActive(target), false);
  });

  it('refuses a deactivated administrator: 401 with the old token, 403 at login, and nothing they ask for happens', SLOW, async () => {
    const { admin } = shared;
    const removed = await createUser('administrator');
    const session = await login(removed);
    const target = await createUser('student');
    // The control: before the deactivation this administrator's token works on this route
    assertStatusBody(await setStatus(target.id, { isActive: true }, session.accessToken), target, true);

    assertOk(await setStatus(removed.id, { isActive: false }, admin.token));

    assertError(await setStatus(removed.id, { isActive: true }, session.accessToken), 401, 'Not authenticated');
    assertError(await setStatus(target.id, { isActive: false }, session.accessToken), 401, 'Not authenticated');
    assertError(await setStatus(admin.user.id, { isActive: false }, session.accessToken), 401, 'Not authenticated');
    assertError(await sendLogin(removed), 403, 'Account is deactivated');
    assert.equal(await isActive(removed), false);
    assert.equal(await isActive(target), true);
    assert.equal(await isActive(admin.user), true);
  });
});

describe('PATCH /api/users/:id/status: deactivation prevents login', () => {
  for (const kind of KINDS) {
    it(`refuses the login of ${kind.name} once deactivated: 403 "Account is deactivated", no cookie, no session`, SLOW, async () => {
      const { admin } = shared;
      const target = await make(kind);
      assert.equal((await sendLogin(target)).status, 200, 'the account could not log in to begin with');
      const sessionsBefore = (await tokenRows({ user: target._id })).length;

      assertOk(await setStatus(target.id, { isActive: false }, admin.token));

      for (const email of [target.gucEmail, `  ${target.gucEmail.toUpperCase()} `]) {
        const res = await api().post(LOGIN).send({ email, password: PASSWORD });
        assertError(res, 403, 'Account is deactivated');
        assert.equal(res.headers['set-cookie'], undefined, 'a cookie was set for a deactivated account');
      }
      // Without the password the answer is the one an unknown email gets
      assertError(await sendLogin(target, 'Wrong-Password-1!'), 401, 'Invalid email or password');
      assert.equal(
        (await tokenRows({ user: target._id })).length,
        sessionsBefore,
        'a session was created for a deactivated account'
      );
    });

    it(`rejects the access token and the refresh token of ${kind.name}, in every session, from the next request after deactivation`, SLOW, async () => {
      const { admin } = shared;
      const target = await make(kind);
      // Two logins are two sessions, as on a laptop and a phone
      const sessions = [await login(target), await login(target)];
      for (const session of sessions) {
        for (const path of PROTECTED) {
          assert.equal((await get(path, session.accessToken)).status, 200, `GET ${path} did not work to begin with`);
        }
      }

      assertOk(await setStatus(target.id, { isActive: false }, admin.token));

      for (const session of sessions) {
        for (const path of PROTECTED) {
          const res = await get(path, session.accessToken);
          assert.equal(res.status, 401, `GET ${path} answered ${res.status}: ${res.text}`);
          assertError(res, 401, 'Not authenticated');
          assert.equal(res.text.includes(target.gucEmail), false, 'the refusal carries the account');
        }
        const refreshed = await refreshWith(session.refreshToken);
        assertError(refreshed, 403, 'Account is deactivated');
        assert.equal(refreshed.headers['set-cookie'], undefined, 'a cookie was set for a deactivated account');
      }
      assert.equal((await tokenRows({ user: target._id })).length, 2, 'a token was issued to a deactivated account');
      // Not even a token signed after the deactivation, for a session that is otherwise live
      const signedLater = signAccess(target.id, { sid: await startSession(target) });
      assertError(await me(signedLater), 401, 'Not authenticated');
    });

    it(`lets ${kind.name} log in again once reactivated`, SLOW, async () => {
      const { admin } = shared;
      const target = await make(kind);
      await login(target);
      assertOk(await setStatus(target.id, { isActive: false }, admin.token));
      assertError(await sendLogin(target), 403, 'Account is deactivated');

      assertOk(await setStatus(target.id, { isActive: true }, admin.token));

      const res = await sendLogin(target);
      assertOk(res);
      assert.deepEqual(Object.keys(res.body).sort(), ['accessToken', 'user']);
      assert.deepEqual(res.body.user, sessionUser(target));
      const mine = await me(res.body.accessToken);
      assertOk(mine);
      assert.deepEqual(mine.body, { user: sessionUser(target) });
      for (const path of PROTECTED) assert.equal((await get(path, res.body.accessToken)).status, 200, `GET ${path}`);
      const cookie = refreshCookie(res);
      assert.ok(cookie, 'the login after reactivation set no refresh cookie');
      const refreshed = await refreshWith(cookie.value);
      assertOk(refreshed);
      assert.deepEqual(refreshed.body.user, sessionUser(target));
    });
  }

  it('sends a deactivated account no password-reset code, so the password cannot be used to get back in', SLOW, async () => {
    const { admin } = shared;
    const target = await createUser('student');
    assertOk(await setStatus(target.id, { isActive: false }, admin.token));

    const res = await api().post('/api/auth/password-reset/request').send({ email: target.gucEmail });

    // The same answer a real account gets (DOCUMENTATION.md section 2.2), but nothing is sent or stored
    assertOk(res);
    assert.deepEqual(res.body, { message: 'If this email has an account, a verification code has been sent to it' });
    assert.equal(emailsTo(target.gucEmail).length, 0, 'a code was emailed to a deactivated account');
    assertTestDb();
    assert.equal(await Otp.countDocuments({ email: target.gucEmail }), 0, 'a code was stored for a deactivated account');
  });

  it('reports what sessions opened before a deactivation can do after the reactivation (not asserted)', SLOW, async (t) => {
    const { admin } = shared;
    const target = await createUser('student');
    // One session sends nothing while the account is deactivated; the other tries to refresh
    const quiet = await login(target);
    const busy = await login(target);
    assertOk(await setStatus(target.id, { isActive: false }, admin.token));
    assertError(await refreshWith(busy.refreshToken), 403, 'Account is deactivated');
    const whileOff = sessionsOf(await snapshot(), target);

    assertOk(await setStatus(target.id, { isActive: true }, admin.token));

    const seen = {
      'access token of the session that stayed quiet': (await me(quiet.accessToken)).status,
      'refresh token of the session that stayed quiet': (await refreshWith(quiet.refreshToken)).status,
      'access token of the session that tried to refresh while deactivated': (await me(busy.accessToken)).status,
      'refresh token of the session that tried to refresh while deactivated': (await refreshWith(busy.refreshToken)).status,
    };
    for (const [what, status] of Object.entries(seen)) {
      assert.ok([200, 401, 403].includes(status), `${what} answered ${status}`);
      t.diagnostic(`REQ10 after reactivation, the ${what} answers ${status}`);
    }
    t.diagnostic(`REQ10 session rows of the account while it was deactivated: ${whileOff}`);
  });
});

describe('PATCH /api/users/:id/status: nothing is deleted', () => {
  for (const kind of KINDS) {
    it(`keeps the account of ${kind.name} and every document that points at it, through deactivation and reactivation`, SLOW, async (t) => {
      const target = await accountWithHistory(kind);
      await login(target);
      await login(target);
      const { admin } = shared;
      const before = await snapshot();
      const references = referencesTo(before, target);
      assert.ok(references >= 3, `only ${references} document(s) point at the fixture, so little could be lost`);

      assertOk(await setStatus(target.id, { isActive: false }, admin.token));
      const whileOff = await snapshot();
      const addedOff = assertHistoryKept(before, whileOff, [[target, false]]);

      assertOk(await setStatus(target.id, { isActive: true }, admin.token));
      const afterOn = await snapshot();
      const addedOn = assertHistoryKept(before, afterOn, [[target, true]]);

      t.diagnostic(
        `REQ10 ${kind.name}: ${references} documents point at the account; its session rows were ` +
          `${sessionsOf(before, target)} before, ${sessionsOf(whileOff, target)} while deactivated, ` +
          `${sessionsOf(afterOn, target)} after reactivation; documents added by the two requests: ` +
          `${JSON.stringify([...addedOff, ...addedOn])}`
      );
    });
  }

  it('gives a reactivated student back exactly the profile, notifications and wallet they had', SLOW, async () => {
    const target = await accountWithHistory(ADVISING_STUDENT);
    const { admin } = shared;
    const views = async (token) => {
      const seen = {};
      for (const path of [PROFILE, NOTIFICATIONS, WALLET]) {
        const res = await get(path, token);
        assert.equal(res.status, 200, `GET ${path} answered ${res.status}: ${res.text}`);
        seen[path] = res.body;
      }
      return seen;
    };
    const session = await login(target);
    const before = await views(session.accessToken);
    assert.equal(before[NOTIFICATIONS].notifications.length, 2, 'the fixture has no notifications to lose');
    assert.equal(before[WALLET].history.length, 3, 'the fixture has no wallet history to lose');
    assert.equal(before[WALLET].balance, 650000);
    assert.ok(before[PROFILE].profile.assignedAdvisor, 'the fixture has no advisor to lose');
    assert.equal(before[PROFILE].profile.scheduleStatus, 'Processed', 'the fixture has no schedule to lose');

    assertOk(await setStatus(target.id, { isActive: false }, admin.token));
    for (const path of [PROFILE, NOTIFICATIONS, WALLET]) {
      assertError(await get(path, session.accessToken), 401, 'Not authenticated');
    }
    assertOk(await setStatus(target.id, { isActive: true }, admin.token));

    assert.deepEqual(await views((await login(target)).accessToken), before);
  });

  it('still shows a deactivated student to an administrator, as inactive and otherwise unchanged (GET /api/students/:id)', SLOW, async (t) => {
    const target = await accountWithHistory(ADVISING_STUDENT);
    const { admin } = shared;
    const details = async () => {
      const res = await get(`/api/students/${target.id}`, admin.token);
      assert.equal(res.status, 200, `GET /api/students/:id answered ${res.status}: ${res.text}`);
      return res.body.data;
    };
    // Everything but the status itself and the two timestamps a status change may move
    const record = ({ accountStatus, updatedAt, lastUpdate, ...rest }) => rest;
    const before = await details();
    assert.equal(before.accountStatus, 'active');
    assert.equal(before.workflowStatus, 'Processed', 'the fixture has no schedule to lose');
    assert.ok(before.assignedAdvisor, 'the fixture has no advisor to lose');

    assertOk(await setStatus(target.id, { isActive: false }, admin.token));
    const whileOff = await details();
    assert.equal(whileOff.accountStatus, 'inactive');
    assert.deepEqual(record(whileOff), record(before));

    assertOk(await setStatus(target.id, { isActive: true }, admin.token));
    const afterOn = await details();
    assert.equal(afterOn.accountStatus, 'active');
    assert.deepEqual(record(afterOn), record(before));
    t.diagnostic(
      `REQ10 the student list's lastUpdate was ${before.lastUpdate} before, ${whileOff.lastUpdate} while ` +
        `deactivated and ${afterOn.lastUpdate} after reactivation`
    );
  });

  it('still shows a deactivated advisor to a coordinator, as inactive and otherwise unchanged (GET /api/advisors/lookup)', SLOW, async () => {
    const target = await accountWithHistory(ADVISOR);
    const { admin } = shared;
    const coordinator = await createUser('coordinator');
    const coordinatorToken = (await login(coordinator)).accessToken;
    const lookup = async () => {
      const res = await get('/api/advisors/lookup', coordinatorToken).query({ email: target.gucEmail });
      assert.equal(res.status, 200, `GET /api/advisors/lookup answered ${res.status}: ${res.text}`);
      return res.body.data;
    };
    const before = await lookup();
    assert.equal(before.accountStatus, 'active');
    assert.equal(before.inAdvisingSystem, true, 'the fixture is not in the advising system');

    assertOk(await setStatus(target.id, { isActive: false }, admin.token));
    assert.deepEqual(await lookup(), { ...before, accountStatus: 'inactive' });

    assertOk(await setStatus(target.id, { isActive: true }, admin.token));
    assert.deepEqual(await lookup(), before);
  });

  it('has no route that deletes an account: every other method on these paths answers 404 { message: "Not Found" }', SLOW, async () => {
    const { admin } = shared;
    const target = await createUser('student');
    const before = await snapshot();
    const routes = [
      ['delete', `/api/users/${target.id}`],
      ['delete', statusPath(target.id)],
      ['delete', '/api/users'],
      ['put', statusPath(target.id)],
      ['post', statusPath(target.id)],
      ['get', statusPath(target.id)],
      ['patch', `/api/users/${target.id}`],
      ['put', `/api/users/${target.id}`],
    ];

    for (const [method, path] of routes) {
      const res = await bearer(api()[method](path), admin.token).send({ isActive: false });
      assert.equal(res.status, 404, `${method.toUpperCase()} ${path} answered ${res.status}: ${res.text}`);
      assertError(res, 404, 'Not Found');
    }

    assert.deepEqual(await snapshot(), before);
  });
});

describe('PATCH /api/users/:id/status: the id in the path', () => {
  it('answers 404 { message: "User not found" } for a well-formed id that matches no account', SLOW, async () => {
    const { admin } = shared;
    const student = await createUser('student');
    await addNotifications(student);
    assertTestDb();
    const notification = await Notification.findOne({ user: student._id }).lean();
    const before = await snapshot();

    for (const body of [{ isActive: false }, { isActive: true }]) {
      assertError(await setStatus(oid(), body, admin.token), 404, 'User not found');
      // The id of a document in another collection is not an account either
      assertError(await setStatus(notification._id, body, admin.token), 404, 'User not found');
    }

    assert.deepEqual(await snapshot(), before);
  });

  it('answers 400 "Invalid <field>: <value>" for an id that is not a database id', SLOW, async (t) => {
    const { admin } = shared;
    const target = await createUser('student');
    const before = await snapshot();
    const ids = [
      'abc',
      '123',
      'me',
      'undefined',
      target.studentId,
      target.gucEmail,
      target.id.slice(0, 23),
      `${target.id}0`,
      'z'.repeat(24),
      'twelve-chars',
    ];

    for (const id of ids) {
      const res = await setStatus(encodeURIComponent(id), { isActive: false }, admin.token);
      assert.equal(res.status, 400, `the id "${id}" answered ${res.status}: ${res.text}`);
      assertError(res, 400, /^Invalid \w+: /);
      assert.ok(res.body.message.endsWith(`: ${id}`), `the message for "${id}" is "${res.body.message}"`);
      if (id === 'abc') t.diagnostic(`REQ10 the message for the id "abc" is ${JSON.stringify(res.body.message)}`);
    }

    assert.deepEqual(await snapshot(), before);
  });
});

describe('PATCH /api/users/:id/status: the request body', () => {
  // Sends each body to a new active account as an administrator and expects the same refusal
  async function assertRefused(sends, message) {
    const { admin } = shared;
    const target = await createUser('student');
    const before = await snapshot();
    const messages = new Set();
    for (const [name, send] of sends) {
      const res = await send(bearer(api().patch(statusPath(target.id)), admin.token));
      assert.equal(res.status, 400, `${name} answered ${res.status}: ${res.text}`);
      assertError(res, 400);
      const matches = message instanceof RegExp ? message.test(res.body.message) : res.body.message === message;
      assert.ok(matches, `${name} answered the message ${JSON.stringify(res.body.message)}, not ${message}`);
      messages.add(res.body.message);
    }
    assert.deepEqual(await snapshot(), before);
    return [...messages];
  }

  it('answers 400 "body" is required when no body is sent, or one that is not JSON', SLOW, async () => {
    await assertRefused(
      [
        ['no body', (req) => req],
        ['a form body', (req) => req.type('form').send('isActive=false')],
        ['a text body', (req) => req.set('Content-Type', 'text/plain').send('{"isActive":false}')],
      ],
      '"body" is required'
    );
  });

  // Express reads an empty body that is declared as JSON as {}, so the answer names the missing field.
  // DOCUMENTATION.md section 1.2 describes this case.
  it('answers 400 "isActive" is required when the content type is JSON but the body is empty', SLOW, async () => {
    await assertRefused(
      [
        ['a JSON content type with no content', (req) => req.set('Content-Type', 'application/json')],
        ['a JSON content type with an empty string', (req) => req.set('Content-Type', 'application/json').send('')],
      ],
      '"isActive" is required'
    );
  });

  it('answers 400 "body" must be of type object when the JSON is an array', SLOW, async () => {
    await assertRefused(
      [
        ['an empty array', (req) => req.send([])],
        ['an array holding a boolean', (req) => req.send([false])],
        ['an array holding the right object', (req) => req.send([{ isActive: false }])],
      ],
      '"body" must be of type object'
    );
  });

  it('answers 400 "isActive" is required when the field is missing or named differently', SLOW, async () => {
    const bodies = [
      {},
      { active: false },
      { IsActive: false },
      { isactive: false },
      { is_active: false },
      { status: 'inactive' },
      { accountStatus: 'inactive' },
      { user: { isActive: false } },
    ];
    await assertRefused(
      bodies.map((body) => [JSON.stringify(body), (req) => req.send(body)]),
      '"isActive" is required'
    );
  });

  it('answers 400 naming "isActive" when the value cannot be read as true or false', SLOW, async (t) => {
    const values = [null, 'maybe', '', 'inactive', 'active', 2, -1, 0.5, [], [false], {}, { value: false }];
    // The wording is the validation library's, so only the field it names is asserted
    const messages = await assertRefused(
      values.map((value) => [JSON.stringify({ isActive: value }), (req) => req.send({ isActive: value })]),
      /"isActive"/
    );
    t.diagnostic(`REQ10 messages for an isActive that is not a boolean: ${JSON.stringify(messages)}`);
  });

  it('answers 400 "Invalid JSON body" when the body is not valid JSON', SLOW, async () => {
    const raw = (text) => (req) => req.set('Content-Type', 'application/json').send(text);
    await assertRefused(
      [
        ['a cut-off object', raw('{"isActive": ')],
        ['an unquoted key', raw('{isActive: false}')],
        ['a bare word', raw('deactivate')],
      ],
      'Invalid JSON body'
    );
  });
});

describe('PATCH /api/users/:id/status: the success response', () => {
  // A student with everything a user record can hold, and two sessions
  async function fullStudent() {
    const { advisor, coordinator } = shared;
    const student = await createUser('student', {
      studentType: 'advising',
      assignedAdvisor: advisor._id,
      advisorHistory: [{ advisor: advisor._id, assignedBy: coordinator._id }],
    });
    const sessions = [await login(student), await login(student)];
    return { student, sessions };
  }

  it('carries no password, password hash or token, and sets no cookie', SLOW, async () => {
    const { admin } = shared;
    const { student, sessions } = await fullStudent();
    const stored = await storedUser(student);
    assert.match(stored.password, /^\$2[aby]\$10\$.{53}$/, 'the fixture has no hash that could leak');
    const rows = await tokenRows({ user: student._id });
    assert.equal(rows.length, 2, 'the fixture has no session that could leak');

    for (const body of [{ isActive: false }, { isActive: true }]) {
      const res = await setStatus(student.id, body, admin.token);

      assertStatusBody(res, student, body.isActive);
      const keys = allKeys(res.body);
      for (const hidden of ['password', 'passwordHash', 'tokenHash', 'accessToken', 'refreshToken', 'token']) {
        assert.equal(keys.includes(hidden), false, `"${hidden}" is a key in the body`);
      }
      const everything = res.text + JSON.stringify(res.headers);
      assert.equal(everything.includes(stored.password), false, 'the password hash is in the response');
      assert.equal(everything.includes(PASSWORD), false, 'the password is in the response');
      for (const row of rows) assert.equal(everything.includes(row.tokenHash), false, 'a token hash is in the response');
      for (const session of [...sessions, { accessToken: admin.token }]) {
        assert.equal(everything.includes(session.accessToken), false, 'an access token is in the response');
      }
      assert.equal(res.headers['set-cookie'], undefined, 'changing a status set a cookie');
    }
  });

  it('names the account by "id" like every other response of the API, in camelCase keys (CLAUDE.md convention 6)', SLOW, async () => {
    const { admin } = shared;
    const { student } = await fullStudent();

    const res = await setStatus(student.id, { isActive: false }, admin.token);

    assertOk(res);
    // Login, /me, the student list and the advisor endpoints all return "id"; none returns "_id"
    const notCamelCase = keysOf(res.body).filter((key) => !/^[a-z][A-Za-z0-9]*$/.test(key));
    assert.deepEqual(notCamelCase, [], 'keys that are not camelCase');
    assert.equal(res.body.user.id, student.id);
  });

  it('reports the keys the body carries for each kind of account (not asserted)', SLOW, async (t) => {
    const { admin } = shared;
    const { student } = await fullStudent();
    const targets = { 'an advising student': student };
    for (const role of ['advisor', 'coordinator', 'administrator']) targets[role] = await createUser(role);

    for (const [name, target] of Object.entries(targets)) {
      const res = await setStatus(target.id, { isActive: false }, admin.token);
      assertOk(res);
      t.diagnostic(`REQ10 body keys for ${name}: ${JSON.stringify(keysOf(res.body))}`);
    }
  });
});

describe('PATCH /api/users/:id/status: cases the sheet does not settle', () => {
  it('leaves an account as it is when it is given the status it already has (the answer is reported, not asserted)', SLOW, async (t) => {
    const { admin } = shared;
    const active = await createUser('advisor');
    const session = await login(active);
    const deactivated = await createUser('advisor', { isActive: false });
    const before = await snapshot();

    const stayOn = await setStatus(active.id, { isActive: true }, admin.token);
    const stayOff = await setStatus(deactivated.id, { isActive: false }, admin.token);

    for (const res of [stayOn, stayOff]) {
      assert.ok(res.status < 500, `answered ${res.status}: ${res.text}`);
      if (res.status !== 200) assertError(res, res.status);
    }
    assertHistoryKept(before, await snapshot(), [[active, true], [deactivated, false]]);
    assert.equal((await me(session.accessToken)).status, 200, 'activating an active account ended its session');
    assertError(await sendLogin(deactivated), 403, 'Account is deactivated');
    t.diagnostic(
      `REQ10 activating an active account answers ${stayOn.status}; deactivating a deactivated account ` +
        `answers ${stayOff.status}`
    );
  });

  it('never reads a value that is not a boolean as the opposite status (which values are accepted is reported)', VERY_SLOW, async (t) => {
    const { admin } = shared;
    const values = [
      ['false', false],
      ['true', true],
      ['FALSE', false],
      ['True', true],
      [0, false],
      [1, true],
      ['0', false],
      ['1', true],
      ['no', false],
      ['yes', true],
      ['off', false],
      ['on', true],
    ];
    const seen = [];
    const target = await createUser('coordinator');

    for (const [value, meaning] of values) {
      // Put in the opposite status first, so an accepted value has to change it
      await updateUser(target, { isActive: !meaning });
      const res = await setStatus(target.id, { isActive: value }, admin.token);
      if (res.status === 200) {
        assert.equal(await isActive(target), meaning, `${JSON.stringify(value)} was accepted and stored as ${!meaning}`);
        assert.equal(res.body.user.isActive, meaning);
      } else {
        assertError(res, 400, /"isActive"/);
        assert.equal(await isActive(target), !meaning, `${JSON.stringify(value)} was refused but changed the account`);
      }
      seen.push(`${JSON.stringify(value)} ${res.status}`);
    }
    t.diagnostic(`REQ10 isActive values that are not booleans: ${seen.join(', ')}`);
  });

  it('reports what happens when an administrator deactivates their own account while another administrator is active', SLOW, async (t) => {
    const other = shared.admin;
    const self = await newAdmin();

    const res = await setStatus(self.user.id, { isActive: false }, self.token);

    assert.ok(res.status < 500, `answered ${res.status}: ${res.text}`);
    if (res.status === 200) {
      // Then it is a deactivation like any other, and another administrator can undo it
      assert.equal(await isActive(self.user), false);
      assertError(await me(self.token), 401, 'Not authenticated');
      assertError(await sendLogin(self.user), 403, 'Account is deactivated');
      assertOk(await setStatus(self.user.id, { isActive: true }, other.token));
      assert.equal((await sendLogin(self.user)).status, 200);
    } else {
      assertError(res, res.status);
      assert.equal(await isActive(self.user), true);
      assert.equal((await me(self.token)).status, 200);
    }
    t.diagnostic(`REQ10 an administrator deactivating their own account answers ${res.status}`);
  });

  it('reports what else is written when the record predates a field the model now fills in (not asserted)', SLOW, async (t) => {
    const { admin } = shared;
    const target = await createUser('advisor');
    // An advisor stored before inAdvisingSystem existed
    await updateUser(target, { $unset: { inAdvisingSystem: 1 } });
    const before = await storedUser(target);
    assert.equal('inAdvisingSystem' in before, false, 'the fixture still has the field');

    const res = await setStatus(target.id, { isActive: false }, admin.token);

    assert.ok(res.status < 500, `answered ${res.status}: ${res.text}`);
    const stored = await storedUser(target);
    const changed = [...new Set([...Object.keys(before), ...Object.keys(stored)])].filter(
      (key) => JSON.stringify(before[key]) !== JSON.stringify(stored[key])
    );
    t.diagnostic(`REQ10 deactivating an advisor record without inAdvisingSystem answers ${res.status} and writes: ${changed.join(', ')}`);
  });

  it("reports what a student is shown once their assigned advisor is deactivated (not asserted beyond: the assignment is kept)", SLOW, async (t) => {
    const { admin } = shared;
    const advisor = await createUser('advisor', { inAdvisingSystem: true });
    const student = await createUser('student', { studentType: 'advising', assignedAdvisor: advisor._id });
    const { accessToken } = await login(student);

    assertOk(await setStatus(advisor.id, { isActive: false }, admin.token));

    assert.equal(String((await storedUser(student)).assignedAdvisor), advisor.id, 'the assignment was removed');
    const profile = await get(PROFILE, accessToken);
    const details = await get(`/api/students/${student.id}`, admin.token);
    t.diagnostic(
      `REQ10 with a deactivated advisor, the student's profile (${profile.status}) shows assignedAdvisor ` +
        `${JSON.stringify(profile.body?.profile?.assignedAdvisor)} and the student list (${details.status}) shows ` +
        `${JSON.stringify(details.body?.data?.assignedAdvisor)}`
    );
  });

  // Kept last: it switches every other administrator off for a moment, the shared one included
  it('reports what happens when the only active administrator deactivates their own account', SLOW, async (t) => {
    const last = await newAdmin();
    assertTestDb();
    const others = await User.find({ role: 'administrator', isActive: true, _id: { $ne: last.user._id } })
      .select('_id')
      .lean();
    const otherIds = others.map((user) => user._id);
    const activeAdministrators = () => User.countDocuments({ role: 'administrator', isActive: true });
    try {
      assertTestDb();
      await User.updateMany({ _id: { $in: otherIds } }, { isActive: false });
      assert.equal(await activeAdministrators(), 1, 'the fixture is not the only active administrator');

      const res = await setStatus(last.user.id, { isActive: false }, last.token);

      assert.ok(res.status < 500, `answered ${res.status}: ${res.text}`);
      const left = await activeAdministrators();
      if (res.status === 200) {
        assert.equal(left, 0);
        // Nobody is left who may call the endpoint, so the API offers no way back
        assertError(await setStatus(last.user.id, { isActive: true }, last.token), 401, 'Not authenticated');
        assertError(await sendLogin(last.user), 403, 'Account is deactivated');
      } else {
        assertError(res, res.status);
        assert.equal(left, 1);
      }
      t.diagnostic(
        `REQ10 the only active administrator deactivating their own account answers ${res.status}; ` +
          `${left} active administrator(s) remain`
      );
    } finally {
      assertTestDb();
      await User.updateMany({ _id: { $in: otherIds } }, { isActive: true });
    }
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
