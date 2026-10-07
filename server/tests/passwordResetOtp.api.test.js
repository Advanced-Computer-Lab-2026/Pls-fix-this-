// API tests for requirement 2 of the sheet: "reset my password using a one-time password sent to my GUC
// email", for its five actors. tests/passwordReset.api.test.js already tests each of the three endpoints
// in detail; this file adds what that one leaves open: every actor end to end (an advising student
// included), the code reaching the account's own address and nothing else, "one-time" across a whole
// reset and under simultaneous use, "my" password and nobody else's, and what holds once the new
// password is saved. Run against Timeplex_test. Resend is replaced by a fake before the first request,
// so no email is ever really sent.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import app from '../src/app.js';
import Otp from '../src/modules/auth/otp.model.js';
import PasswordResetToken from '../src/modules/auth/passwordResetToken.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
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
  api,
  assertError,
  createUser,
  login,
  me,
  refreshCookie,
  refreshWith,
  sha256,
  storedUser,
} from './helpers/authFixtures.js';
import {
  TEST_API_KEY,
  TEST_FROM,
  codeIn,
  emailsTo,
  mockResend,
  networkDown,
  outbox,
  withResendReply,
} from './helpers/emailFixtures.js';

// Generous: bcrypt runs at cost 10 for every account, code, password and login
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const REQUEST = '/api/auth/password-reset/request';
const VERIFY = '/api/auth/password-reset/verify';
const CONFIRM = '/api/auth/password-reset/confirm';

const NEW_PASSWORD = 'New-Passw0rd!';

// The messages of DOCUMENTATION.md, sections 1.2, 2.1 and 2.2
const CODE_SENT = 'If this email has an account, a verification code has been sent to it';
const INVALID_CODE = 'Code expired or invalid';
const INVALID_TOKEN = 'Reset token expired or invalid';
const PASSWORD_UPDATED = 'Password updated. Log in with your new password';
const SEND_FAILED = 'We could not send the email. Please try again later';
const COOLDOWN = 'A code was requested moments ago. Wait a minute before requesting another';
const WRONG_LOGIN = 'Invalid email or password';
const NOT_AUTHENTICATED = 'Not authenticated';
const INVALID_SESSION = 'Invalid token';
const GUC_EMAIL_ONLY = 'email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)';
const SIX_DIGITS = 'code must be the 6-digit code from the email';

// Every request comes from its own address unless a test passes one, so the per-IP limits never
// carry over from one test to the next
let addresses = 0;
function nextIp() {
  addresses += 1;
  return `10.${(addresses >> 16) & 255}.${(addresses >> 8) & 255}.${addresses & 255}`;
}

const post = (path, body, ip = nextIp()) => api().post(path).set('X-Forwarded-For', ip).send(body);
const requestCode = (email, ip) => post(REQUEST, { email }, ip);
const verify = (email, code, ip) => post(VERIFY, { email, code }, ip);
const confirm = (resetToken, newPassword, ip) => post(CONFIRM, { resetToken, newPassword }, ip);
const loginWith = (email, password) => api().post('/api/auth/login').send({ email, password });

// Supertest sends a request only when it is awaited; this sends it now and hands back the promise
const start = (pending) => pending.then((res) => res);

// A valid 6-digit code that is guaranteed not to be the given one
const wrong = (code) => String(100000 + ((Number(code) - 100000 + 1) % 900000));

const otpRow = (email) => {
  assertTestDb();
  return Otp.findOne({ email }).lean();
};

const resetRows = (user) => {
  assertTestDb();
  return PasswordResetToken.find({ user: user._id }).lean();
};

// What login, refresh and /me return for an account, written out from section 2.1
const sessionUser = (user) => ({ id: user.id, name: user.fullName, email: user.gucEmail, role: user.role });

// The account as stored, without the two fields a password change is allowed to touch
async function storedWithoutPassword(user) {
  const { password, updatedAt, ...rest } = await storedUser(user);
  return rest;
}

// The email carries one recipient, written as a plain string, and none of the other ways Resend has
// of delivering a copy: cc, bcc, reply_to, headers, attachments
function assertAddressedOnlyTo(mail, address) {
  assert.equal(mail.to, address);
  assert.deepEqual(Object.keys(mail).sort(), [
    'authorization',
    'from',
    'html',
    'idempotencyKey',
    'subject',
    'tags',
    'text',
    'to',
  ]);
}

// Requests a code for the user and returns it, read from the email the app "sent"
async function issueCode(user) {
  const res = await requestCode(user.gucEmail);
  assert.equal(res.status, 200, `requesting a code failed with ${res.status}: ${res.text}`);
  return codeIn(emailsTo(user.gucEmail).at(-1));
}

// Requests a code and verifies it, returning the reset token
async function issueResetToken(user) {
  const res = await verify(user.gucEmail, await issueCode(user));
  assert.equal(res.status, 200, `verifying the code failed with ${res.status}: ${res.text}`);
  return res.body.resetToken;
}

// The three steps in a row, each of which has to succeed
async function resetThroughApi(user, newPassword) {
  const code = await issueCode(user);
  const verified = await verify(user.gucEmail, code);
  assert.equal(verified.status, 200, `verifying the code failed with ${verified.status}: ${verified.text}`);
  const confirmed = await confirm(verified.body.resetToken, newPassword);
  assert.equal(confirmed.status, 200, `confirming failed with ${confirmed.status}: ${confirmed.text}`);
  return { code, resetToken: verified.body.resetToken };
}

// Holds the app at the point where it stores a session for the user, which is after it has checked the
// password or the refresh token, until release() is called. held resolves once the app is waiting there.
// If the app stores a session in some other way nothing is held, and the request simply finishes first.
function holdSessionStore(t, user) {
  let reportHeld;
  const held = new Promise((resolve) => {
    reportHeld = resolve;
  });
  let release;
  const released = new Promise((resolve) => {
    release = resolve;
  });
  const storeSession = RefreshToken.create;
  t.mock.method(RefreshToken, 'create', async function create(doc, ...rest) {
    if (String(doc?.user) === user.id) {
      reportHeld();
      await released;
    }
    return storeSession.call(this, doc, ...rest);
  });
  return { held, release };
}

// An advisor no test changes: the one the advising students of this file are assigned to
let assignedAdvisor;

// The five actors of the requirement. The database has four roles: the two kinds of student differ in
// studentType, and an advising student has an advisor and a history of assignments on the account.
const ACTORS = [
  { name: 'Normal Student', role: 'student', studentType: 'normal', domain: '@student.guc.edu.eg' },
  { name: 'Advising Student', role: 'student', studentType: 'advising', domain: '@student.guc.edu.eg' },
  { name: 'Advisor', role: 'advisor', domain: '@guc.edu.eg' },
  { name: 'Coordinator', role: 'coordinator', domain: '@guc.edu.eg' },
  { name: 'Administrator', role: 'administrator', domain: '@guc.edu.eg' },
];

async function createActor(actor, overrides = {}) {
  const advising = actor.studentType === 'advising' && {
    studentType: 'advising',
    assignedAdvisor: assignedAdvisor._id,
    advisorHistory: [{ advisor: assignedAdvisor._id, assignedAt: new Date('2026-09-20T09:00:00.000Z') }],
  };
  const user = await createUser(actor.role, { ...advising, ...overrides });
  assert.equal(user.role, actor.role);
  assert.equal(user.studentType, actor.studentType);
  assert.ok(user.gucEmail.endsWith(actor.domain), `${user.gucEmail} is not the GUC address of a ${actor.name}`);
  return user;
}

before(async () => {
  mockResend();
  // One trusted proxy hop, so X-Forwarded-For sets the client address each request appears to come from
  app.set('trust proxy', 1);
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  assignedAdvisor = await createUser('advisor', { inAdvisingSystem: true });
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('requirement 2, end to end: each actor resets their own password with the emailed code', () => {
  for (const actor of ACTORS) {
    it(`${actor.name}: the code reaches their GUC address, then only the new password works`, VERY_SLOW, async () => {
      const user = await createActor(actor);
      const accountBefore = await storedWithoutPassword(user);
      const { password: oldHash } = await storedUser(user);
      const oldSession = await login(user);
      const sentBefore = outbox.length;

      // Step 1, with no access token: the code goes to the account's own address
      const requested = await requestCode(user.gucEmail);
      assert.equal(requested.status, 200, requested.text);
      assert.deepEqual(requested.body, { message: CODE_SENT });
      const sent = outbox.slice(sentBefore);
      assert.equal(sent.length, 1, `${sent.length} emails were sent for one request`);
      assertAddressedOnlyTo(sent[0], user.gucEmail);
      const code = codeIn(sent[0]);
      assert.match(code, /^[0-9]{6}$/);
      // The HTML part shows that same code and no other 6-digit number
      assert.deepEqual(sent[0].html.match(/\b[0-9]{6}\b/g), [code]);

      // Step 2: the code is exchanged for a reset token
      const verified = await verify(user.gucEmail, code);
      assert.equal(verified.status, 200, verified.text);
      assert.deepEqual(Object.keys(verified.body), ['resetToken']);
      assert.match(verified.body.resetToken, /^[0-9a-f]{64}$/);
      const { resetToken } = verified.body;

      // Step 3: the new password is saved
      const confirmed = await confirm(resetToken, NEW_PASSWORD);
      assert.equal(confirmed.status, 200, confirmed.text);
      assert.deepEqual(confirmed.body, { message: PASSWORD_UPDATED });

      // The old password is gone and the new one logs in as the same account
      assertError(await loginWith(user.gucEmail, PASSWORD), 401, WRONG_LOGIN);
      const newSession = await login(user, NEW_PASSWORD);
      assert.deepEqual(newSession.res.body, { accessToken: newSession.accessToken, user: sessionUser(user) });

      // The session opened with the old password is ended; the one opened with the new password is not,
      // also after the old session's tokens were tried
      assertError(await me(oldSession.accessToken), 401, NOT_AUTHENTICATED);
      assertError(await refreshWith(oldSession.refreshToken), 401, INVALID_SESSION);
      const whoAmI = await me(newSession.accessToken);
      assert.equal(whoAmI.status, 200, whoAmI.text);
      assert.deepEqual(whoAmI.body, { user: sessionUser(user) });

      // One-time: neither the code nor the reset token can be used for a second reset
      assertError(await verify(user.gucEmail, code), 400, INVALID_CODE);
      assertError(await confirm(resetToken, 'Another-Passw0rd!'), 400, INVALID_TOKEN);
      assert.equal(await otpRow(user.gucEmail), null, 'a code is still stored after the reset');
      assert.deepEqual(await resetRows(user), [], 'a reset token is still stored after the reset');

      // Nothing but the password changed on the account, and the whole reset sent one email
      assert.deepEqual(await storedWithoutPassword(user), accountBefore);
      assert.notEqual((await storedUser(user)).password, oldHash);
      assert.equal(outbox.length, sentBefore + 1, 'the reset sent more than the one email with the code');
    });
  }

  it('all five actors at the same moment: each ends up with their own new password', VERY_SLOW, async () => {
    const users = [];
    for (const actor of ACTORS) users.push(await createActor(actor));
    const passwords = users.map((user, index) => `Actor-${index}-Passw0rd!`);

    await Promise.all(
      users.map(async (user, index) => {
        const requested = await requestCode(user.gucEmail);
        assert.equal(requested.status, 200, requested.text);
        const mails = emailsTo(user.gucEmail);
        assert.equal(mails.length, 1);
        const verified = await verify(user.gucEmail, codeIn(mails[0]));
        assert.equal(verified.status, 200, verified.text);
        const confirmed = await confirm(verified.body.resetToken, passwords[index]);
        assert.equal(confirmed.status, 200, confirmed.text);
      })
    );

    for (const [index, user] of users.entries()) {
      const own = await loginWith(user.gucEmail, passwords[index]);
      assert.equal(own.status, 200, `${ACTORS[index].name}: ${own.text}`);
      assert.deepEqual(own.body.user, sessionUser(user));
    }
    // A password that was set for one account opens no other
    assertError(await loginWith(users[0].gucEmail, passwords[1]), 401, WRONG_LOGIN);
    assertError(await loginWith(users[4].gucEmail, passwords[0]), 401, WRONG_LOGIN);
  });
});

describe('"sent to my GUC email": the code reaches the address of the account and nothing else', () => {
  it('goes only to the address stored on the account, whatever else the request names', VERY_SLOW, async () => {
    const owner = await createUser('student');
    const outsider = await createUser('advisor');
    const { accessToken } = await login(outsider);
    const sentBefore = outbox.length;

    // Valid GUC addresses that are not the account's: the same name on the other GUC domain, a tagged
    // and a prefixed variant, and one that only matches if the lookup treats "." as "any character"
    const [name, domain] = owner.gucEmail.split('@');
    const [staffName] = outsider.gucEmail.split('@');
    const lookalikes = [
      `${name}@guc.edu.eg`,
      `${staffName}@student.guc.edu.eg`,
      `${name}+reset@${domain}`,
      `x${owner.gucEmail}`,
      `${name.replace('u', '.')}@${domain}`,
    ];
    for (const email of lookalikes) {
      const res = await requestCode(email);
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { message: CODE_SENT });
      assert.equal(await otpRow(email), null, `a code was stored for ${email}`);
    }
    assert.equal(outbox.length, sentBefore, 'a code was sent for an address that is not an account');

    // Somebody else is logged in and names their own address everywhere the request has room for one
    const theirs = outsider.gucEmail;
    const res = await api()
      .post(REQUEST)
      .query({ email: theirs, to: theirs })
      .set('X-Forwarded-For', nextIp())
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        email: owner.gucEmail,
        to: theirs,
        cc: theirs,
        bcc: theirs,
        replyTo: theirs,
        reply_to: theirs,
        gucEmail: theirs,
        from: `Someone <${theirs}>`,
      });

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { message: CODE_SENT });
    const sent = outbox.slice(sentBefore);
    assert.equal(sent.length, 1, `${sent.length} emails were sent for one request`);
    assertAddressedOnlyTo(sent[0], owner.gucEmail);
    assert.equal(sent[0].from, TEST_FROM);
    assert.equal(JSON.stringify(sent[0]).includes(theirs), false, "the other account's address is in the email");
    assert.equal(await otpRow(theirs), null, 'a code was stored for the other account');
    assert.equal(emailsTo(theirs).length, 0);
  });

  it('is in no response and no log of a whole reset; nor are the reset token and the new password', VERY_SLOW, async (t) => {
    const user = await createUser('coordinator');
    const log = t.mock.method(console, 'log', () => {});
    const error = t.mock.method(console, 'error', () => {});
    const answers = [];
    const record = async (step, pending) => {
      const res = await pending;
      answers.push([step, `${res.text}\n${JSON.stringify(res.headers)}`]);
      return res;
    };

    assert.equal((await record('the request', requestCode(user.gucEmail))).status, 200);
    const code = codeIn(emailsTo(user.gucEmail)[0]);
    const { codeHash } = await otpRow(user.gucEmail);
    assertError(await record('a second request during the cooldown', requestCode(user.gucEmail)), 429, COOLDOWN);
    assertError(await record('a wrong code', verify(user.gucEmail, wrong(code))), 400, INVALID_CODE);
    const verified = await record('the right code', verify(user.gucEmail, code));
    assert.equal(verified.status, 200, verified.text);
    const { resetToken } = verified.body;
    assertError(await record('a weak password', confirm(resetToken, 'weak')), 400);
    assert.equal((await record('the new password', confirm(resetToken, NEW_PASSWORD))).status, 200);
    assertError(await record('the code again', verify(user.gucEmail, code)), 400, INVALID_CODE);
    assertError(await record('the reset token again', confirm(resetToken, NEW_PASSWORD)), 400, INVALID_TOKEN);
    const loggedIn = await record('the login', loginWith(user.gucEmail, NEW_PASSWORD));
    assert.equal(loggedIn.status, 200, loggedIn.text);
    assert.equal((await record('GET /me', me(loggedIn.body.accessToken))).status, 200);

    const { password: passwordHash } = await storedUser(user);
    const secrets = [
      ['the code', code],
      ['the hash of the code', codeHash],
      ['the hash of the reset token', sha256(resetToken)],
      ['the new password', NEW_PASSWORD],
      ['the hash of the new password', passwordHash],
    ];
    for (const [step, shown] of answers) {
      for (const [name, secret] of secrets) {
        assert.equal(shown.includes(secret), false, `${name} is in the answer to ${step}`);
      }
      // The reset token appears once: in the answer that issues it
      assert.equal(shown.includes(resetToken), step === 'the right code', `the reset token and the answer to ${step}`);
    }
    const logged = [...log.mock.calls, ...error.mock.calls]
      .map((call) => call.arguments.map(String).join(' '))
      .join('\n');
    for (const [name, secret] of [...secrets, ['the reset token', resetToken]]) {
      assert.equal(logged.includes(secret), false, `${name} was logged`);
    }
  });
});

describe('"one-time": a code and a reset token each work exactly once', () => {
  it('sends a different code for every request', VERY_SLOW, async () => {
    for (let account = 1; account <= 4; account += 1) await issueCode(await createUser('student'));

    // Every code this file was sent so far, these four included. With 900 000 possible codes two equal
    // ones are possible but rare, so one repeat is allowed and two are not.
    const codes = outbox.map(codeIn);
    assert.ok(codes.length >= 4);
    assert.ok(
      new Set(codes).size >= codes.length - 1,
      `only ${new Set(codes).size} different codes in ${codes.length} emails: ${codes.join(', ')}`
    );
  });

  it('needs a new code for a second reset: nothing of the first reset can be reused', VERY_SLOW, async (t) => {
    // Only the clock is faked, so the minute between two requests for one email passes without waiting
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const user = await createUser('administrator');
    const first = await resetThroughApi(user, 'First-Passw0rd!');
    const session = await login(user, 'First-Passw0rd!');
    t.mock.timers.tick(61_000);

    // The first reset's code and token are spent, with or without a new password to set
    assertError(await verify(user.gucEmail, first.code), 400, INVALID_CODE);
    assertError(await confirm(first.resetToken, 'Second-Passw0rd!'), 400, INVALID_TOKEN);
    assert.equal((await loginWith(user.gucEmail, 'First-Passw0rd!')).status, 200);

    const second = await resetThroughApi(user, 'Second-Passw0rd!');

    assert.equal(emailsTo(user.gucEmail).length, 2, 'the second reset did not send its own code');
    assert.notEqual(second.resetToken, first.resetToken);
    assertError(await loginWith(user.gucEmail, 'First-Passw0rd!'), 401, WRONG_LOGIN);
    assert.equal((await loginWith(user.gucEmail, 'Second-Passw0rd!')).status, 200);
    assertError(await me(session.accessToken), 401, NOT_AUTHENTICATED);
  });

  it('sends one code when two requests for one email arrive together, and that code works', SLOW, async () => {
    const user = await createUser('advisor');

    const responses = await Promise.all([requestCode(user.gucEmail), requestCode(user.gucEmail)]);

    assert.deepEqual(responses.map((res) => res.status).sort(), [200, 429]);
    assertError(responses.find((res) => res.status === 429), 429, COOLDOWN);
    const mails = emailsTo(user.gucEmail);
    assert.equal(mails.length, 1, `${mails.length} codes were emailed`);
    assert.equal((await verify(user.gucEmail, codeIn(mails[0]))).status, 200);
  });

  it('accepts the right code once when it is submitted twice at once on the last allowed attempt', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    // 5 attempts are allowed per code, so after 4 wrong ones the next submission is still within the limit
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);
    }

    const responses = await Promise.all([verify(user.gucEmail, code), verify(user.gucEmail, code)]);

    const statuses = responses.map((res) => `${res.status} ${res.body.message ?? 'with a reset token'}`);
    const winners = responses.filter((res) => res.status === 200);
    assert.equal(winners.length, 1, `the two submissions were answered: ${statuses.join(' | ')}`);
    assert.equal((await resetRows(user))[0].tokenHash, sha256(winners[0].body.resetToken));
  });
});

describe('"my password": the reset changes the account the code was emailed to and no other', () => {
  it('changes only that account, whatever other account the verify and confirm requests name', VERY_SLOW, async () => {
    const owner = await createUser('student');
    const other = await createUser('administrator');
    const otherSession = await login(other);
    const otherBefore = await storedUser(other);
    const code = await issueCode(owner);
    const naming = { user: other.id, userId: other.id, id: other.id, _id: other.id, gucEmail: other.gucEmail };
    const send = (path, body) =>
      api()
        .post(path)
        .query({ email: other.gucEmail, userId: other.id })
        .set('X-Forwarded-For', nextIp())
        .set('Authorization', `Bearer ${otherSession.accessToken}`)
        .send({ ...naming, ...body });

    const verified = await send(VERIFY, { email: owner.gucEmail, code });
    assert.equal(verified.status, 200, verified.text);
    assert.deepEqual(Object.keys(verified.body), ['resetToken']);
    assert.deepEqual(await resetRows(other), [], 'the reset token belongs to the other account');

    const confirmed = await send(CONFIRM, {
      resetToken: verified.body.resetToken,
      newPassword: NEW_PASSWORD,
      email: other.gucEmail,
    });
    assert.equal(confirmed.status, 200, confirmed.text);
    assert.deepEqual(confirmed.body, { message: PASSWORD_UPDATED });

    // The owner's password changed
    assert.equal((await loginWith(owner.gucEmail, NEW_PASSWORD)).status, 200);
    // The other account is exactly as it was, password hash included, and is still logged in
    assert.deepEqual(await storedUser(other), otherBefore);
    assert.equal((await me(otherSession.accessToken)).status, 200);
    assertError(await loginWith(other.gucEmail, NEW_PASSWORD), 401, WRONG_LOGIN);
    for (const res of [verified, confirmed]) {
      assert.equal(res.text.includes(other.gucEmail), false, 'the answer carries the other account');
      assert.equal(res.text.includes(other.fullName), false, 'the answer carries the other account');
    }
  });

  it('leaves the account exactly as it was until the new password is confirmed', VERY_SLOW, async () => {
    const user = await createActor(ACTORS[1]);
    const session = await login(user);
    const accountBefore = await storedUser(user);

    const code = await issueCode(user);
    assert.deepEqual(await storedUser(user), accountBefore, 'requesting a code changed the account');
    assert.equal((await me(session.accessToken)).status, 200, 'requesting a code ended the session');

    // There is no way past step 2: the code is not a reset token, with or without the email beside it
    const skipping = { email: user.gucEmail, newPassword: NEW_PASSWORD };
    assertError(await post(CONFIRM, { ...skipping, code }), 400, '"resetToken" is required');
    assertError(await post(CONFIRM, { ...skipping, resetToken: code }), 400, INVALID_TOKEN);
    assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);

    // A new password sent along with the code is not saved by step 2
    const verified = await post(VERIFY, { email: user.gucEmail, code, newPassword: NEW_PASSWORD });
    assert.equal(verified.status, 200, verified.text);
    assertError(await confirm(verified.body.resetToken, 'weak'), 400);

    assert.deepEqual(await storedUser(user), accountBefore, 'the account changed before the reset was confirmed');
    assert.equal((await me(session.accessToken)).status, 200, 'the session ended before the reset was confirmed');
    assert.equal((await refreshWith(session.refreshToken)).status, 200);
    assert.equal((await loginWith(user.gucEmail, PASSWORD)).status, 200, 'the old password stopped working early');
    assertError(await loginWith(user.gucEmail, NEW_PASSWORD), 401, WRONG_LOGIN);
  });
});

describe('once the new password is saved', () => {
  it('accepts exactly the password that was sent, spaces and non-English letters included', VERY_SLOW, async () => {
    const user = await createUser('student');
    const typed = '  Nëw Passw0rd-سر!  ';

    assert.equal((await confirm(await issueResetToken(user), typed)).status, 200);

    const loggedIn = await loginWith(user.gucEmail, typed);
    assert.equal(loggedIn.status, 200, loggedIn.text);
    assert.deepEqual(loggedIn.body.user, sessionUser(user));
  });

  // bcrypt reads only the first 72 bytes of a password. A longer one would also open the account to any
  // other password that starts with the same 72 bytes, so nothing longer may be chosen.
  it('refuses a new password longer than the 72 bytes bcrypt reads, and counts every byte of one that fits', VERY_SLOW, async () => {
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);
    const longest = `Ab1!${'x'.repeat(68)}`;
    assert.equal(Buffer.byteLength(longest), 72);

    // 73 bytes two ways: one more letter, and the same 72 characters with a last letter that takes two bytes
    for (const tooLong of [`${longest}y`, `${longest.slice(0, 71)}\u00e9`]) {
      assert.equal(Buffer.byteLength(tooLong), 73);
      assertError(await confirm(resetToken, tooLong), 400, '"newPassword" must be at most 72 bytes long');
    }
    assert.equal((await loginWith(user.gucEmail, PASSWORD)).status, 200, 'a refused password changed the account');

    // The refusals did not spend the reset token
    assert.equal((await confirm(resetToken, longest)).status, 200);
    assert.equal((await loginWith(user.gucEmail, longest)).status, 200);
    // Changing only the last byte gives a wrong password
    assertError(await loginWith(user.gucEmail, `${longest.slice(0, 71)}y`), 401, WRONG_LOGIN);
  });

  it('ends a session that a login with the old password opens while the reset is being saved', VERY_SLOW, async (t) => {
    const user = await createUser('advisor');
    const resetToken = await issueResetToken(user);

    // The login has checked the old password and is about to store its session when the reset runs
    const { held, release } = holdSessionStore(t, user);
    const loggingIn = start(loginWith(user.gucEmail, PASSWORD));
    await Promise.race([held, loggingIn]);
    const confirmed = await confirm(resetToken, NEW_PASSWORD);
    release();
    const loggedIn = await loggingIn;

    assert.equal(confirmed.status, 200, confirmed.text);
    // The login may be refused, or it may be answered and its session ended; it may not stay logged in
    if (loggedIn.status !== 200) return assertError(loggedIn, 401, WRONG_LOGIN);
    const stillIn = await me(loggedIn.body.accessToken);
    assert.equal(
      stillIn.status,
      401,
      'a session opened with the old password is still live after the reset: ' +
        `GET /me answered ${stillIn.status} ${stillIn.text}`
    );
    assertError(await refreshWith(refreshCookie(loggedIn).value), 401);
  });

  it('ends a session whose refresh is being answered while the reset is being saved', VERY_SLOW, async (t) => {
    const user = await createUser('coordinator');
    const session = await login(user);
    const resetToken = await issueResetToken(user);

    // The refresh has accepted the old session's token and is about to store the next one when the reset runs
    const { held, release } = holdSessionStore(t, user);
    const refreshing = start(refreshWith(session.refreshToken));
    await Promise.race([held, refreshing]);
    const confirmed = await confirm(resetToken, NEW_PASSWORD);
    release();
    const refreshed = await refreshing;

    assert.equal(confirmed.status, 200, confirmed.text);
    if (refreshed.status !== 200) return assertError(refreshed, 401);
    const stillIn = await me(refreshed.body.accessToken);
    assert.equal(
      stillIn.status,
      401,
      `the session is still live after the reset: GET /me answered ${stillIn.status} ${stillIn.text}`
    );
    assertError(await refreshWith(refreshCookie(refreshed).value), 401);
  });

  it('leaves no live session to old-password logins that arrive while the reset is in flight', VERY_SLOW, async () => {
    const user = await createUser('advisor');
    const resetToken = await issueResetToken(user);

    // Nothing is held here: the reset and eight logins with the old password are simply sent together,
    // the logins 15 ms apart
    const confirming = start(confirm(resetToken, NEW_PASSWORD));
    const logins = [];
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      logins.push(start(loginWith(user.gucEmail, PASSWORD)));
      await delay(15);
    }
    const confirmed = await confirming;
    assert.equal(confirmed.status, 200, confirmed.text);
    const answers = await Promise.all(logins);

    // A login that was let in proved the old password, so its session has to have ended with the reset
    const opened = answers.filter((res) => res.status === 200);
    for (const res of answers.filter((res) => res.status !== 200)) assertError(res, 401, WRONG_LOGIN);
    let live = 0;
    for (const res of opened) {
      if ((await me(res.body.accessToken)).status !== 401) live += 1;
    }
    assert.equal(
      live,
      0,
      `${live} of the ${opened.length} sessions opened with the old password are still live after the reset`
    );
  });
});

describe('a deactivated account', () => {
  for (const actor of ACTORS) {
    it(`${actor.name}: is sent no code and stays as it was`, SLOW, async () => {
      const user = await createActor(actor, { isActive: false });
      const accountBefore = await storedUser(user);
      const sentBefore = outbox.length;

      const res = await requestCode(user.gucEmail);

      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { message: CODE_SENT });
      assert.equal(outbox.length, sentBefore, 'an email was sent for a deactivated account');
      assert.equal(await otpRow(user.gucEmail), null, 'a code was stored for a deactivated account');
      assert.deepEqual(await storedUser(user), accountBefore);
    });
  }

  it('deactivated by an administrator gets no code, and resets again once reactivated', VERY_SLOW, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const administrator = await createUser('administrator');
    const user = await createUser('coordinator');
    const { accessToken } = await login(administrator);
    const setActive = (isActive) =>
      api().patch(`/api/users/${user.id}/status`).set('Authorization', `Bearer ${accessToken}`).send({ isActive });

    const deactivated = await setActive(false);
    assert.equal(deactivated.status, 200, `deactivating failed with ${deactivated.status}: ${deactivated.text}`);
    const sentBefore = outbox.length;
    const refused = await requestCode(user.gucEmail);
    assert.equal(refused.status, 200, refused.text);
    assert.deepEqual(refused.body, { message: CODE_SENT });
    assert.equal(outbox.length, sentBefore, 'an email was sent for a deactivated account');

    const reactivated = await setActive(true);
    assert.equal(reactivated.status, 200, `reactivating failed with ${reactivated.status}: ${reactivated.text}`);
    t.mock.timers.tick(61_000);
    await resetThroughApi(user, NEW_PASSWORD);

    assert.equal((await loginWith(user.gucEmail, NEW_PASSWORD)).status, 200);
    assertError(await loginWith(user.gucEmail, PASSWORD), 401, WRONG_LOGIN);
  });
});

describe('answers an invalid request with the documented message and sends nothing', () => {
  const email = 'someone@student.guc.edu.eg';
  const resetToken = 'a'.repeat(64);
  const json = (body) => (req) => req.send(body);

  const cases = [
    [REQUEST, 'no body', (req) => req, '"body" is required'],
    [REQUEST, 'a form-encoded body', (req) => req.type('form').send({ email }), '"body" is required'],
    [REQUEST, 'a JSON array', json([{ email }]), '"body" must be of type object'],
    [
      REQUEST,
      'a body that is not valid JSON',
      (req) => req.set('Content-Type', 'application/json').send('{"email":'),
      'Invalid JSON body',
    ],
    [REQUEST, 'a missing email', json({}), '"email" is required'],
    [REQUEST, 'an empty email', json({ email: '' }), '"email" is not allowed to be empty'],
    [REQUEST, 'an email that is a number', json({ email: 42 }), '"email" must be a string'],
    [REQUEST, 'an email outside GUC', json({ email: 'someone@gmail.com' }), GUC_EMAIL_ONLY],
    [VERIFY, 'an empty object', json({}), '"email" is required, "code" is required'],
    [VERIFY, 'an email outside GUC', json({ email: 'someone@gmail.com', code: '123456' }), GUC_EMAIL_ONLY],
    [VERIFY, 'a 5-digit code', json({ email, code: '12345' }), SIX_DIGITS],
    [VERIFY, 'a code with a letter', json({ email, code: '12345a' }), SIX_DIGITS],
    [VERIFY, 'an empty code', json({ email, code: '' }), '"code" is not allowed to be empty'],
    [VERIFY, 'a code sent as a number', json({ email, code: 123456 }), '"code" must be a string'],
    [CONFIRM, 'an empty object', json({}), '"resetToken" is required, "newPassword" is required'],
    [
      CONFIRM,
      'a reset token longer than 256 characters',
      json({ resetToken: 'a'.repeat(257), newPassword: NEW_PASSWORD }),
      '"resetToken" length must be less than or equal to 256 characters long',
    ],
    [
      CONFIRM,
      'an empty reset token',
      json({ resetToken: '', newPassword: NEW_PASSWORD }),
      '"resetToken" is not allowed to be empty',
    ],
    [
      CONFIRM,
      'a 7-character password',
      json({ resetToken, newPassword: 'Ab1!xyz' }),
      '"newPassword" length must be at least 8 characters long',
    ],
    [
      CONFIRM,
      'a 73-byte password',
      json({ resetToken, newPassword: `Ab1!${'x'.repeat(69)}` }),
      '"newPassword" must be at most 72 bytes long',
    ],
    [
      CONFIRM,
      'a password of lowercase letters only',
      json({ resetToken, newPassword: 'password' }),
      '"newPassword" must contain an uppercase letter, "newPassword" must contain a digit, ' +
        '"newPassword" must contain a special character',
    ],
    [
      CONFIRM,
      'a password with no lowercase letter',
      json({ resetToken, newPassword: 'NEW-PASSW0RD!' }),
      '"newPassword" must contain a lowercase letter',
    ],
  ];

  for (const [path, name, build, message] of cases) {
    it(`${path.split('/').at(-1)}: ${name}`, SLOW, async () => {
      const sentBefore = outbox.length;
      assertError(await build(api().post(path).set('X-Forwarded-For', nextIp())), 400, message);
      assert.equal(outbox.length, sentBefore, 'an invalid request sent an email');
    });
  }
});

// The requirement and the documentation do not say what should happen here. These tests assert only
// what is settled and write what they saw into the report as a diagnostic line starting "OBSERVED".
describe('behaviour the requirement does not settle (observed, not asserted)', () => {
  it('when a new code cannot be sent: the code that was delivered before, and the next try', SLOW, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    t.mock.method(console, 'error', () => {});
    const user = await createUser('student');
    const delivered = await issueCode(user);
    t.mock.timers.tick(61_000);

    const failed = await withResendReply(networkDown, () => requestCode(user.gucEmail));
    assertError(failed, 503, SEND_FAILED);

    const earlierCode = await verify(user.gucEmail, delivered);
    const retry = await requestCode(user.gucEmail);
    assert.ok([200, 400].includes(earlierCode.status), earlierCode.text);
    assert.ok([200, 429].includes(retry.status), retry.text);
    t.diagnostic(
      `OBSERVED after a 503 on "resend code": the code delivered earlier is answered ${earlierCode.status}` +
        `${earlierCode.body.message ? ` "${earlierCode.body.message}"` : ' with a reset token'}; ` +
        `an immediate retry is answered ${retry.status} "${retry.body.message}"`
    );
  });

  it('a code requested but not yet used when another reset of the same account completes', VERY_SLOW, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);
    t.mock.timers.tick(61_000);
    const pending = await issueCode(user);
    assert.equal((await confirm(resetToken, NEW_PASSWORD)).status, 200);

    const later = await verify(user.gucEmail, pending);

    assert.ok([200, 400].includes(later.status), later.text);
    t.diagnostic(
      `OBSERVED after a completed reset: a code emailed before it and not yet used is answered ${later.status}` +
        `${later.body.message ? ` "${later.body.message}"` : ' with a new reset token'}`
    );
  });

  it('resetting to the password the account already has', SLOW, async (t) => {
    const user = await createUser('student');
    const session = await login(user);

    const res = await confirm(await issueResetToken(user), PASSWORD);

    assert.ok([200, 400].includes(res.status), res.text);
    const stillIn = await me(session.accessToken);
    t.diagnostic(
      `OBSERVED when the new password equals the current one: confirm is answered ${res.status} ` +
        `"${res.body.message}"; the session that was open then answers ${stillIn.status}`
    );
  });
});

describe('database safety, checked last', () => {
  it('handed every email of the run to the fake Resend, each for one account created by this file', () => {
    assert.ok(outbox.length > 0, 'no email was recorded, so the fake is not in place');
    for (const mail of outbox) {
      assert.equal(mail.authorization, `Bearer ${TEST_API_KEY}`);
      assert.equal(mail.from, TEST_FROM);
      assert.equal(typeof mail.to, 'string');
      assert.match(mail.to, /^(student|advisor|coordinator|administrator)\.[0-9]+@(student\.)?guc\.edu\.eg$/);
    }
  });

  it('sent every command of the run to Timeplex_test', () => {
    const commands = commandsByDatabase();
    assert.ok(commands.Timeplex_test?.insert > 0, 'no write was recorded, so the command log is not working');
    // admin only ever receives the driver's own session housekeeping, never data commands
    const others = Object.keys(commands).filter((name) => name !== 'Timeplex_test' && name !== 'admin');
    assert.deepEqual(others, []);
  });
});
