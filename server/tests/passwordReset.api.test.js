// API tests for /api/auth/password-reset: requesting a code, verifying it and setting the new password,
// run against Timeplex_test. Resend is replaced by a fake, so no email is ever really sent.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import app from '../src/app.js';
import Otp from '../src/modules/auth/otp.model.js';
import PasswordResetToken from '../src/modules/auth/passwordResetToken.model.js';
import * as authService from '../src/modules/auth/auth.service.js';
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
  refreshWith,
  sha256,
  storedUser,
  updateUser,
  withEnv,
} from './helpers/authFixtures.js';
import {
  TEST_API_KEY,
  TEST_FROM,
  codeIn,
  emailsTo,
  mockResend,
  networkDown,
  outbox,
  resendError,
  withResendReply,
} from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const REQUEST = '/api/auth/password-reset/request';
const VERIFY = '/api/auth/password-reset/verify';
const CONFIRM = '/api/auth/password-reset/confirm';

const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];
const NEW_PASSWORD = 'New-Passw0rd!';

const CODE_SENT = 'If this email has an account, a verification code has been sent to it';
const INVALID_CODE = 'Code expired or invalid';
const TOO_MANY_ATTEMPTS = 'Too many incorrect attempts. Request a new code';
const INVALID_TOKEN = 'Reset token expired or invalid';
const PASSWORD_UPDATED = 'Password updated. Log in with your new password';
const SEND_FAILED = 'We could not send the email. Please try again later';
const COOLDOWN = 'A code was requested moments ago. Wait a minute before requesting another';
const EMAIL_LIMIT = 'Too many codes requested for this email. Try again later';
const IP_REQUEST_LIMIT = 'Too many password reset requests. Try again later';
const IP_VERIFY_LIMIT = 'Too many attempts. Try again later';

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

let strangers = 0;
// A GUC email that has no account
const unknownEmail = () => `nobody.${(strangers += 1)}@student.guc.edu.eg`;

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

const expire = async (model, filter) => {
  assertTestDb();
  const { modifiedCount } = await model.updateOne(filter, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal(modifiedCount, 1, 'there was no row to expire');
};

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

// A second code for the same email, issued through the service because the route's cooldown would refuse it
async function reissueCode(user) {
  assertTestDb();
  await authService.requestPasswordReset({ email: user.gucEmail });
  return codeIn(emailsTo(user.gucEmail).at(-1));
}

before(async () => {
  mockResend();
  // One trusted proxy hop, so X-Forwarded-For sets the client address each request appears to come from
  app.set('trust proxy', 1);
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('POST /api/auth/password-reset/request', () => {
  for (const role of ROLES) {
    it(`emails a 6-digit code to a ${role}`, SLOW, async () => {
      const user = await createUser(role);

      const res = await requestCode(user.gucEmail);

      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { message: CODE_SENT });
      const mails = emailsTo(user.gucEmail);
      assert.equal(mails.length, 1);
      assert.equal(mails[0].authorization, `Bearer ${TEST_API_KEY}`);
      assert.equal(mails[0].from, TEST_FROM);
      assert.equal(mails[0].subject, 'Your Advisely password reset code');
      const code = codeIn(mails[0]);
      assert.match(code, /^[1-9][0-9]{5}$/);
      assert.ok(mails[0].html.includes(code), 'the code is missing from the HTML part');
      assert.match(mails[0].text, /expires in 10 minutes/);
    });
  }

  it('keeps the code out of the response and out of the logs', SLOW, async (t) => {
    const user = await createUser('student');
    const log = t.mock.method(console, 'log', () => {});
    const error = t.mock.method(console, 'error', () => {});

    const res = await requestCode(user.gucEmail);

    const code = codeIn(emailsTo(user.gucEmail)[0]);
    const logged = [...log.mock.calls, ...error.mock.calls].map((call) => call.arguments.join(' ')).join('\n');
    assert.equal(res.text.includes(code), false, 'the code is in the response');
    assert.equal(JSON.stringify(res.headers).includes(code), false, 'the code is in a response header');
    assert.equal(logged.includes(code), false, 'the code was logged');
    assert.match(logged, /Email sent, Resend id [0-9a-f-]{36}/);
  });

  it('stores only a bcrypt hash of the code, valid for 10 minutes', SLOW, async () => {
    const user = await createUser('student');
    const sentAt = Date.now();
    const code = await issueCode(user);

    const row = await otpRow(user.gucEmail);

    assert.equal(row.purpose, 'reset_password');
    assert.equal(row.attempts, 0);
    assert.match(row.codeHash, /^\$2[aby]\$10\$.{53}$/);
    assert.equal(JSON.stringify(row).includes(code), false, 'the plain code is stored');
    assert.equal(await bcrypt.compare(code, row.codeHash), true);
    const lifetime = row.expiresAt.getTime() - sentAt;
    assert.ok(lifetime >= 10 * 60_000 && lifetime < 10.5 * 60_000, `the code lives for ${lifetime} ms`);
  });

  it('answers an unknown email and a deactivated account exactly like a real one, and sends them nothing', SLOW, async () => {
    const active = await createUser('student');
    const deactivated = await createUser('advisor', { isActive: false });
    const noAccount = [unknownEmail(), 'nobody@guc.edu.eg'];
    const sentBefore = outbox.length;

    const known = await requestCode(active.gucEmail);
    assert.equal(known.status, 200, known.text);
    for (const email of [...noAccount, deactivated.gucEmail]) {
      const res = await requestCode(email);
      assert.equal(res.status, known.status);
      assert.equal(res.text, known.text);
      assert.equal(emailsTo(email).length, 0, `an email was sent to ${email}`);
      assert.equal(await otpRow(email), null, `a code was stored for ${email}`);
    }
    assert.equal(outbox.length, sentBefore + 1);
  });

  it('matches the email case-insensitively and ignores whitespace around it', SLOW, async () => {
    const user = await createUser('student');

    const res = await requestCode(`  ${user.gucEmail.toUpperCase()} \n`);

    assert.equal(res.status, 200, res.text);
    assert.equal(emailsTo(user.gucEmail).length, 1);
    const code = codeIn(emailsTo(user.gucEmail)[0]);
    assert.equal((await verify(` ${user.gucEmail.toUpperCase()} `, ` ${code} `)).status, 200);
  });

  it('replaces the previous code when a new one is requested', SLOW, async () => {
    const user = await createUser('student');
    const first = await issueCode(user);
    assertError(await verify(user.gucEmail, wrong(first)), 400, INVALID_CODE);
    assert.equal((await otpRow(user.gucEmail)).attempts, 1);

    const second = await reissueCode(user);

    assertTestDb();
    assert.equal(await Otp.countDocuments({ email: user.gucEmail }), 1);
    assert.equal((await otpRow(user.gucEmail)).attempts, 0, 'the new code did not start with fresh attempts');
    if (first !== second) assertError(await verify(user.gucEmail, first), 400, INVALID_CODE);
    assert.equal((await verify(user.gucEmail, second)).status, 200);
  });

  describe('answers 400 for', () => {
    const invalidBodies = [
      ['an empty object', {}],
      ['an empty email', { email: '' }],
      ['a null email', { email: null }],
      ['a non-GUC domain', { email: 'someone@gmail.com' }],
      ['the lookalike x@guc.edu.eg.evil.com', { email: 'x@guc.edu.eg.evil.com' }],
      ['the lookalike x@staff.guc.edu.eg', { email: 'x@staff.guc.edu.eg' }],
      ['an email with no local part', { email: '@student.guc.edu.eg' }],
      ['two addresses in one field', { email: 'a@guc.edu.eg, b@guc.edu.eg' }],
      ['a non-string email such as { $ne: null }', { email: { $ne: null } }],
      ['an email given as an array', { email: ['a@guc.edu.eg'] }],
    ];

    for (const [name, body] of invalidBodies) {
      it(name, SLOW, async () => {
        const sentBefore = outbox.length;
        assertError(await post(REQUEST, body), 400, /email/);
        assert.equal(outbox.length, sentBefore, 'an invalid request sent an email');
      });
    }

    it('no body at all', SLOW, async () => {
      assertError(await api().post(REQUEST).set('X-Forwarded-For', nextIp()), 400);
    });
  });
});

describe('POST /api/auth/password-reset/verify', () => {
  it('exchanges the right code for a reset token and returns exactly { resetToken }', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);

    const res = await verify(user.gucEmail, code);

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(Object.keys(res.body), ['resetToken']);
    assert.match(res.body.resetToken, /^[0-9a-f]{64}$/);
    assert.equal(await otpRow(user.gucEmail), null, 'the code was not deleted after use');
  });

  it('stores only the SHA-256 hash of the reset token, valid for 10 minutes', SLOW, async () => {
    const user = await createUser('advisor');
    const issuedAt = Date.now();
    const resetToken = await issueResetToken(user);

    const rows = await resetRows(user);

    assert.equal(rows.length, 1);
    assert.equal(rows[0].tokenHash, sha256(resetToken));
    assert.equal(JSON.stringify(rows).includes(resetToken), false, 'the raw reset token is stored');
    const lifetime = rows[0].expiresAt.getTime() - issuedAt;
    assert.ok(lifetime >= 9.5 * 60_000 && lifetime < 10.5 * 60_000, `the token lives for ${lifetime} ms`);
  });

  it('rejects a wrong code, counts the attempt and still accepts the right code afterwards', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);

    assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);

    assert.equal((await otpRow(user.gucEmail)).attempts, 1);
    assert.equal((await resetRows(user)).length, 0, 'a wrong code produced a reset token');
    assert.equal((await verify(user.gucEmail, code)).status, 200);
  });

  it('accepts a code only once', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    const first = await verify(user.gucEmail, code);
    assert.equal(first.status, 200, first.text);

    assertError(await verify(user.gucEmail, code), 400, INVALID_CODE);

    const rows = await resetRows(user);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].tokenHash, sha256(first.body.resetToken), 'the reused code replaced the reset token');
  });

  it('never lets two submissions of the right code at the same moment both succeed', VERY_SLOW, async () => {
    for (let round = 1; round <= 5; round += 1) {
      const user = await createUser('student');
      const code = await issueCode(user);

      const responses = await Promise.all([verify(user.gucEmail, code), verify(user.gucEmail, code)]);

      const winners = responses.filter((res) => res.status === 200);
      assert.equal(winners.length, 1, `round ${round}: ${winners.length} submissions succeeded`);
      assertError(responses.find((res) => res.status !== 200), 400, INVALID_CODE);
      assert.equal((await resetRows(user))[0].tokenHash, sha256(winners[0].body.resetToken));
    }
  });

  it('allows 5 attempts, then answers 429 even for the right code, which stays unusable', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);
      assert.equal((await otpRow(user.gucEmail)).attempts, attempt);
    }

    const spent = await verify(user.gucEmail, code);
    assertError(spent, 429, TOO_MANY_ATTEMPTS);
    // There is nothing to wait for here: the user has to request a new code
    assert.equal(spent.headers['retry-after'], undefined);

    // The spent code is left to expire: it is not counted again and it is never accepted
    assert.equal((await otpRow(user.gucEmail)).attempts, 5, 'a refused submission was counted as an attempt');
    assertError(await verify(user.gucEmail, code), 429, TOO_MANY_ATTEMPTS);
    assert.equal((await resetRows(user)).length, 0);
  });

  it('accepts the right code on the 5th attempt', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);
    }
    assert.equal((await verify(user.gucEmail, code)).status, 200);
  });

  it('never lets guesses sent at the same moment exceed the attempt limit', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    const guesses = Array.from({ length: 12 }, (_, i) => String(100000 + ((Number(code) - 100000 + 1 + i) % 900000)));

    const responses = await Promise.all(guesses.map((guess) => verify(user.gucEmail, guess)));

    // Each compared guess answers 400 "Code expired or invalid"; a guess that found the code already
    // spent answers 429, so exactly 5 were compared
    assert.ok(responses.every((res) => [400, 429].includes(res.status)));
    assert.equal(responses.filter((res) => res.status === 400).length, 5);
    assert.equal((await otpRow(user.gucEmail)).attempts, 5);
    // The spent code is left to expire, and the right code no longer opens it
    assertError(await verify(user.gucEmail, code), 429, TOO_MANY_ATTEMPTS);
  });

  it('rejects an expired code', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    await expire(Otp, { email: user.gucEmail });

    assertError(await verify(user.gucEmail, code), 400, INVALID_CODE);
    assert.equal((await resetRows(user)).length, 0);
  });

  it('answers an email that never requested a code with the same 400', SLOW, async () => {
    const user = await createUser('student');
    assertError(await verify(user.gucEmail, '123456'), 400, INVALID_CODE);
    assertError(await verify(unknownEmail(), '123456'), 400, INVALID_CODE);
  });

  it("does not accept one account's code for another account", SLOW, async () => {
    const owner = await createUser('student');
    const other = await createUser('student');
    const ownerCode = await issueCode(owner);
    const otherCode = await issueCode(other);

    if (ownerCode !== otherCode) assertError(await verify(other.gucEmail, ownerCode), 400, INVALID_CODE);
    assert.equal((await resetRows(other)).length, 0);
    assert.equal((await verify(owner.gucEmail, ownerCode)).status, 200);
  });

  it('rejects the code of an account that was deactivated after it was sent', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    await updateUser(user, { isActive: false });

    assertError(await verify(user.gucEmail, code), 400, INVALID_CODE);
    assert.equal((await resetRows(user)).length, 0);
  });

  it('uses OTP_TTL_MINUTES and OTP_MAX_ATTEMPTS when they are set', SLOW, async () => {
    const user = await createUser('student');
    await withEnv('OTP_TTL_MINUTES', '3', async () => {
      const sentAt = Date.now();
      const code = await issueCode(user);
      assert.match(emailsTo(user.gucEmail).at(-1).text, /expires in 3 minutes/);
      const lifetime = (await otpRow(user.gucEmail)).expiresAt.getTime() - sentAt;
      assert.ok(lifetime >= 3 * 60_000 && lifetime < 3.5 * 60_000, `the code lives for ${lifetime} ms`);

      await withEnv('OTP_MAX_ATTEMPTS', '2', async () => {
        assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);
        assertError(await verify(user.gucEmail, wrong(code)), 400, INVALID_CODE);
        assertError(await verify(user.gucEmail, code), 429, TOO_MANY_ATTEMPTS);
      });
    });
  });

  describe('answers 400 for', () => {
    const email = 'someone@student.guc.edu.eg';
    const invalidBodies = [
      ['an empty object', {}, /email[\s\S]*code/],
      ['a missing code', { email }, /code/],
      ['a missing email', { code: '123456' }, /email/],
      ['a non-GUC email', { email: 'someone@gmail.com', code: '123456' }, /email/],
      ['a 5-digit code', { email, code: '12345' }, /code/],
      ['a 7-digit code', { email, code: '1234567' }, /code/],
      ['a code with a letter', { email, code: '12345a' }, /code/],
      ['a code sent as a number', { email, code: 123456 }, /code/],
      ['a code such as { $ne: null }', { email, code: { $ne: null } }, /code/],
    ];

    for (const [name, body, message] of invalidBodies) {
      it(name, SLOW, async () => {
        assertError(await post(VERIFY, body), 400, message);
      });
    }
  });
});

describe('POST /api/auth/password-reset/confirm', () => {
  it('saves the new password: it logs in, the old one no longer does', SLOW, async () => {
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);

    const res = await confirm(resetToken, NEW_PASSWORD);

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { message: PASSWORD_UPDATED });
    assert.equal(res.headers['set-cookie'], undefined, 'the reset logged the user in');
    assertError(await loginWith(user.gucEmail, PASSWORD), 401, 'Invalid email or password');
    const loggedIn = await loginWith(user.gucEmail, NEW_PASSWORD);
    assert.equal(loggedIn.status, 200, loggedIn.text);
    assert.equal(loggedIn.body.user.id, user.id);
  });

  for (const role of ROLES.filter((role) => role !== 'student')) {
    it(`works for a ${role}`, SLOW, async () => {
      const user = await createUser(role);
      assert.equal((await confirm(await issueResetToken(user), NEW_PASSWORD)).status, 200);
      assert.equal((await loginWith(user.gucEmail, NEW_PASSWORD)).status, 200);
    });
  }

  it('stores the new password as a bcrypt hash and changes nothing else on the account', SLOW, async () => {
    const user = await createUser('student');
    const before = await storedUser(user);

    assert.equal((await confirm(await issueResetToken(user), NEW_PASSWORD)).status, 200);

    const { password, updatedAt, ...rest } = await storedUser(user);
    const { password: oldPassword, updatedAt: oldUpdatedAt, ...restBefore } = before;
    assert.match(password, /^\$2[aby]\$10\$.{53}$/);
    assert.notEqual(password, oldPassword);
    assert.equal(await bcrypt.compare(NEW_PASSWORD, password), true);
    assert.deepEqual(rest, restBefore);
  });

  it('ends every session the account had', SLOW, async () => {
    const user = await createUser('advisor');
    const laptop = await login(user);
    const phone = await login(user);
    assert.equal((await me(laptop.accessToken)).status, 200);

    assert.equal((await confirm(await issueResetToken(user), NEW_PASSWORD)).status, 200);

    for (const session of [laptop, phone]) {
      assertError(await me(session.accessToken), 401);
      assertError(await refreshWith(session.refreshToken), 401);
    }
  });

  it('leaves other accounts and their sessions alone', SLOW, async () => {
    const user = await createUser('student');
    const bystander = await createUser('student');
    const session = await login(bystander);

    assert.equal((await confirm(await issueResetToken(user), NEW_PASSWORD)).status, 200);

    assert.equal((await me(session.accessToken)).status, 200);
    assert.equal((await loginWith(bystander.gucEmail, PASSWORD)).status, 200);
    assertError(await loginWith(bystander.gucEmail, NEW_PASSWORD), 401);
  });

  it('accepts a reset token only once', SLOW, async () => {
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);
    assert.equal((await confirm(resetToken, NEW_PASSWORD)).status, 200);

    assertError(await confirm(resetToken, 'Another-Passw0rd!'), 400, INVALID_TOKEN);

    assert.equal((await resetRows(user)).length, 0);
    assert.equal((await loginWith(user.gucEmail, NEW_PASSWORD)).status, 200);
    assertError(await loginWith(user.gucEmail, 'Another-Passw0rd!'), 401);
  });

  it('never lets two uses of one reset token at the same moment both succeed', VERY_SLOW, async () => {
    for (let round = 1; round <= 5; round += 1) {
      const user = await createUser('student');
      const resetToken = await issueResetToken(user);
      const passwords = ['First-Passw0rd!', 'Second-Passw0rd!'];

      const responses = await Promise.all(passwords.map((password) => confirm(resetToken, password)));

      const winners = responses.filter((res) => res.status === 200);
      assert.equal(winners.length, 1, `round ${round}: ${winners.length} uses succeeded`);
      const winner = passwords[responses.indexOf(winners[0])];
      const loser = passwords.find((password) => password !== winner);
      assert.equal((await loginWith(user.gucEmail, winner)).status, 200);
      assertError(await loginWith(user.gucEmail, loser), 401);
    }
  });

  it('rejects an expired reset token', SLOW, async () => {
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);
    await expire(PasswordResetToken, { user: user._id });

    assertError(await confirm(resetToken, NEW_PASSWORD), 400, INVALID_TOKEN);
    assert.equal((await loginWith(user.gucEmail, PASSWORD)).status, 200);
  });

  it('rejects a reset token once a newer code was verified for the same account', SLOW, async () => {
    const user = await createUser('student');
    const older = await issueResetToken(user);
    const verified = await verify(user.gucEmail, await reissueCode(user));
    assert.equal(verified.status, 200, verified.text);
    const newer = verified.body.resetToken;

    assertError(await confirm(older, NEW_PASSWORD), 400, INVALID_TOKEN);
    assert.equal((await confirm(newer, NEW_PASSWORD)).status, 200);
  });

  it('rejects the reset token of an account that was deactivated after the code was verified', SLOW, async () => {
    const user = await createUser('student');
    const resetToken = await issueResetToken(user);
    const { password } = await storedUser(user);
    await updateUser(user, { isActive: false });

    assertError(await confirm(resetToken, NEW_PASSWORD), 400, INVALID_TOKEN);
    assert.equal((await storedUser(user)).password, password, 'the password of a deactivated account changed');
  });

  it('rejects tokens that were never issued: garbage, the emailed code, an access token', SLOW, async () => {
    const user = await createUser('student');
    const code = await issueCode(user);
    const { accessToken } = await login(user);

    for (const token of ['garbage', 'a'.repeat(64), code, accessToken]) {
      assertError(await confirm(token, NEW_PASSWORD), 400, INVALID_TOKEN);
    }
    assert.equal((await loginWith(user.gucEmail, PASSWORD)).status, 200);
  });

  describe('answers 400 without spending the reset token for a new password', () => {
    const weakPasswords = [
      ['shorter than 8 characters', 'Ab1!xyz', /at least 8 characters/],
      ['longer than 72 bytes', `Ab1!${'x'.repeat(69)}`, /at most 72 bytes/],
      ['with no uppercase letter', 'new-passw0rd!', /must contain an uppercase letter/],
      ['with no lowercase letter', 'NEW-PASSW0RD!', /must contain a lowercase letter/],
      ['with no digit', 'New-Password!', /must contain a digit/],
      ['with no special character', 'NewPassw0rd', /must contain a special character/],
      ['whose only non-alphanumeric character is a space', 'New Passw0rd', /must contain a special character/],
      ['that is empty', '', /newPassword/],
      ['that is not a string', 12345678, /newPassword/],
    ];

    for (const [name, password, message] of weakPasswords) {
      it(name, SLOW, async () => {
        const res = await confirm('a'.repeat(64), password);
        assertError(res, 400, message);
        if (typeof password === 'string' && password.length >= 4) {
          assert.equal(res.text.includes(password), false, 'the rejected password was echoed back');
        }
      });
    }

    it('and names every missing requirement at once', SLOW, async () => {
      const res = await confirm('a'.repeat(64), 'password');
      assertError(res, 400, /uppercase letter[\s\S]*digit[\s\S]*special character/);
    });

    it('and the same token still works once the password is strong enough', SLOW, async () => {
      const user = await createUser('student');
      const resetToken = await issueResetToken(user);

      assertError(await confirm(resetToken, 'weak'), 400);
      assertError(await post(CONFIRM, { resetToken }), 400, /newPassword/);

      assert.equal((await confirm(resetToken, NEW_PASSWORD)).status, 200);
      assert.equal((await loginWith(user.gucEmail, NEW_PASSWORD)).status, 200);
    });
  });

  it('accepts a 72-byte password that login then accepts too', SLOW, async () => {
    const user = await createUser('student');
    const longest = `Ab1!${'x'.repeat(68)}`;
    assert.equal((await confirm(await issueResetToken(user), longest)).status, 200);
    assert.equal((await loginWith(user.gucEmail, longest)).status, 200);
  });

  it('answers 400 for a missing reset token or no body', SLOW, async () => {
    assertError(await post(CONFIRM, { newPassword: NEW_PASSWORD }), 400, /resetToken/);
    assertError(await post(CONFIRM, { resetToken: { $ne: null }, newPassword: NEW_PASSWORD }), 400, /resetToken/);
    assertError(await api().post(CONFIRM), 400);
  });
});

describe('when the email cannot be sent', () => {
  const failures = [
    ['Resend reports that the daily quota is used up', resendError(429, 'daily_quota_exceeded', 'Quota reached')],
    ['Resend rejects the API key', resendError(403, 'invalid_api_key', 'API key is invalid')],
    ['the network is down', networkDown],
  ];

  for (const [name, reply] of failures) {
    it(`answers 503 with a clean message when ${name}, and keeps serving`, SLOW, async (t) => {
      const user = await createUser('student');
      const error = t.mock.method(console, 'error', () => {});

      const res = await withResendReply(reply, () => requestCode(user.gucEmail));

      assertError(res, 503, SEND_FAILED);
      const logged = error.mock.calls.map((call) => call.arguments.map(String).join(' ')).join('\n');
      assert.match(logged, /Email not sent \(/, 'the failure was not logged');
      assert.equal(logged.includes(TEST_API_KEY), false, 'the API key was logged');
      // The server is still up and the account is untouched
      assert.equal((await api().get('/api/health')).status, 200);
      assert.equal((await loginWith(user.gucEmail, PASSWORD)).status, 200);
    });
  }

  it('answers 503 without calling Resend when RESEND_API_KEY is not set', SLOW, async (t) => {
    const user = await createUser('student');
    t.mock.method(console, 'error', () => {});
    const sentBefore = outbox.length;

    const res = await withEnv('RESEND_API_KEY', '', () => requestCode(user.gucEmail));

    assertError(res, 503, SEND_FAILED);
    assert.equal(outbox.length, sentBefore);
  });
});

describe('rate limits', () => {
  // Retry-After is a whole number of seconds, never longer than the window the limit is counted over
  function assertRetryAfter(res, windowSeconds) {
    const seconds = Number(res.headers['retry-after']);
    assert.ok(
      Number.isInteger(seconds) && seconds > 0 && seconds <= windowSeconds,
      `Retry-After is ${res.headers['retry-after']}, expected 1 to ${windowSeconds}`
    );
  }

  it('rejects a second code request for the same email within 60 seconds, then allows one', SLOW, async (t) => {
    // Only the clock is faked, so a minute can pass without waiting for it
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const user = await createUser('student');
    assert.equal((await requestCode(user.gucEmail)).status, 200);

    const tooSoon = await requestCode(user.gucEmail);

    assertError(tooSoon, 429, COOLDOWN);
    assertRetryAfter(tooSoon, 60);
    assert.equal(emailsTo(user.gucEmail).length, 1, 'a second email was sent during the cooldown');

    t.mock.timers.tick(61_000);
    assert.equal((await requestCode(user.gucEmail)).status, 200);
    assert.equal(emailsTo(user.gucEmail).length, 2);
  });

  it('lets a frontend on another origin read Retry-After from a 429', SLOW, async () => {
    const origin = 'http://localhost:5173';
    const email = unknownEmail();
    const send = () => api().post(REQUEST).set('Origin', origin).set('X-Forwarded-For', nextIp()).send({ email });
    assert.equal((await send()).status, 200);

    const limited = await send();

    assertError(limited, 429, COOLDOWN);
    assert.match(limited.headers['retry-after'], /^[0-9]+$/);
    assert.equal(limited.headers['access-control-allow-origin'], origin);
    const exposed = limited.headers['access-control-expose-headers'].split(',').map((name) => name.trim().toLowerCase());
    assert.ok(exposed.includes('retry-after'), `only ${exposed} is exposed`);
  });

  it('applies the cooldown to an unknown email in exactly the same way', SLOW, async () => {
    const user = await createUser('student');
    const stranger = unknownEmail();
    assert.equal((await requestCode(user.gucEmail)).status, 200);
    assert.equal((await requestCode(stranger)).status, 200);

    const known = await requestCode(user.gucEmail);
    const unknown = await requestCode(stranger);

    assertError(known, 429, COOLDOWN);
    assert.equal(unknown.status, known.status);
    assert.equal(unknown.text, known.text);
  });

  it('counts the cooldown per email, whatever the letter case', SLOW, async () => {
    const first = await createUser('student');
    const second = await createUser('student');
    assert.equal((await requestCode(first.gucEmail)).status, 200);
    assert.equal((await requestCode(second.gucEmail)).status, 200);
    assertError(await requestCode(first.gucEmail.toUpperCase()), 429, COOLDOWN);
  });

  it('allows 3 codes per email in 15 minutes', SLOW, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const user = await createUser('student');
    for (let request = 1; request <= 3; request += 1) {
      const res = await requestCode(user.gucEmail);
      assert.equal(res.status, 200, `request ${request}: ${res.text}`);
      t.mock.timers.tick(61_000);
    }

    const overLimit = await requestCode(user.gucEmail);
    assertError(overLimit, 429, EMAIL_LIMIT);
    assertRetryAfter(overLimit, 15 * 60);
    assert.equal(emailsTo(user.gucEmail).length, 3);

    t.mock.timers.tick(15 * 60_000);
    assert.equal((await requestCode(user.gucEmail)).status, 200);
    assert.equal(emailsTo(user.gucEmail).length, 4);
  });

  it('allows 20 code requests per IP in 15 minutes and does not affect other IPs', VERY_SLOW, async () => {
    const ip = nextIp();
    for (let request = 1; request <= 20; request += 1) {
      const res = await requestCode(unknownEmail(), ip);
      assert.equal(res.status, 200, `request ${request}: ${res.text}`);
    }

    const overLimit = await requestCode(unknownEmail(), ip);
    assertError(overLimit, 429, IP_REQUEST_LIMIT);
    assertRetryAfter(overLimit, 15 * 60);
    assert.equal((await requestCode(unknownEmail())).status, 200);
  });

  it('allows 50 verifications per IP in 15 minutes and does not affect other IPs', VERY_SLOW, async () => {
    const ip = nextIp();
    for (let attempt = 1; attempt <= 50; attempt += 1) {
      assertError(await verify(unknownEmail(), '123456', ip), 400, INVALID_CODE);
    }

    const overLimit = await verify(unknownEmail(), '123456', ip);
    assertError(overLimit, 429, IP_VERIFY_LIMIT);
    assertRetryAfter(overLimit, 15 * 60);
    assertError(await verify(unknownEmail(), '123456'), 400, INVALID_CODE);
  });

  it('does not count requests that fail validation', SLOW, async () => {
    const ip = nextIp();
    for (let request = 1; request <= 25; request += 1) {
      assertError(await post(REQUEST, { email: 'someone@gmail.com' }, ip), 400);
    }
    assert.equal((await requestCode(unknownEmail(), ip)).status, 200);
  });
});

describe('cross-cutting behaviour', () => {
  it('answers other methods on the reset paths with 404 { message: "Not Found" }', SLOW, async () => {
    for (const path of [REQUEST, VERIFY, CONFIRM, '/api/auth/password-reset']) {
      assertError(await api().get(path), 404, 'Not Found');
    }
  });

  it('has the unique indexes the reset flow relies on', SLOW, async () => {
    const unique = async (model) =>
      (await model.collection.indexes()).filter((index) => index.unique).map((index) => Object.keys(index.key).join('+'));
    assert.deepEqual(await unique(Otp), ['email+purpose']);
    assert.deepEqual((await unique(PasswordResetToken)).sort(), ['tokenHash', 'user']);
  });

  it('lets MongoDB delete expired codes and reset tokens by itself', SLOW, async () => {
    for (const model of [Otp, PasswordResetToken]) {
      const ttl = (await model.collection.indexes()).find((index) => index.expireAfterSeconds !== undefined);
      assert.deepEqual(ttl?.key, { expiresAt: 1 });
      assert.equal(ttl.expireAfterSeconds, 0);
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
});
