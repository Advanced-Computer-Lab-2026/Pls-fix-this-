// API tests for /api/auth: login, the auth middleware, refresh rotation and logout, run against Timeplex_test
import 'dotenv/config';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../src/modules/users/user.model.js';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import { auth, requireRole } from '../src/core/middleware/auth.js';
import { requireRole as requireRoleItself } from '../src/core/middleware/requireRole.js';
import { errorHandler } from '../src/core/middleware/errorHandler.js';
import {
  TEST_DB_NAME,
  assertTestDb,
  buildIndexes,
  buildTestUri,
  clearTestDb,
  commandsByDatabase,
  connectTestDb,
  dropTestDb,
  uriSource,
} from './helpers/testDb.js';
import {
  ACCESS_TTL,
  PASSWORD,
  REFRESH_TTL,
  allKeys,
  api,
  assertError,
  cookieExpiry,
  createUser,
  login,
  logoutWith,
  me,
  refreshCookie,
  refreshWith,
  sha256,
  signAccess,
  signRefresh,
  startSession,
  storedUser,
  tokenRow,
  tokenRows,
  unsignedToken,
  updateUser,
  withEnv,
} from './helpers/authFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const LOGIN = '/api/auth/login';
const REFRESH = '/api/auth/refresh';
const LOGOUT = '/api/auth/logout';
const ME = '/api/auth/me';

const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];
const ORIGIN = 'http://localhost:5173';
const SEVEN_DAYS_MS = REFRESH_TTL * 1000;

// One active account per role plus a deactivated one, shared by the tests that do not change them
const users = {};

const publicUser = (user) => ({ id: user.id, name: user.fullName, email: user.gucEmail, role: user.role });

const sendLogin = (body) => api().post(LOGIN).send(body);

before(async () => {
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  for (const role of ROLES) users[role] = await createUser(role);
  users.deactivated = await createUser('advisor', { isActive: false });
}, VERY_SLOW);

after(async () => {
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('test database isolation', () => {
  it('builds the test URI by replacing only the database name', () => {
    const source = new URL(process.env[uriSource()]);
    const test = new URL(buildTestUri());
    assert.equal(test.pathname, `/${TEST_DB_NAME}`);
    // Compared as booleans so a failure can never print credentials
    for (const part of ['protocol', 'username', 'password', 'host', 'search']) {
      assert.ok(test[part] === source[part], `${part} was changed`);
    }
  });

  it('is connected to Timeplex_test and nothing else', () => {
    assert.equal(mongoose.connection.name, 'Timeplex_test');
    assert.equal(mongoose.connection.db.databaseName, 'Timeplex_test');
    assert.doesNotThrow(() => assertTestDb());
  });

  it('has a guard that refuses every other database', () => {
    for (const name of ['Timeplex', 'timeplex_test', 'Timeplex_test2', 'Timeplex_tes', 'test', '', undefined]) {
      assert.throws(
        () => assertTestDb({ name, readyState: 1, db: { databaseName: name } }),
        /Refusing to touch/,
        `the guard accepted "${name}"`
      );
    }
    assert.throws(
      () => assertTestDb({ name: TEST_DB_NAME, readyState: 1, db: { databaseName: 'Timeplex' } }),
      /Refusing to touch/
    );
    assert.throws(
      () => assertTestDb({ name: TEST_DB_NAME, readyState: 0, db: { databaseName: TEST_DB_NAME } }),
      /Not connected/
    );
  });

  it('has the unique indexes the app relies on', SLOW, async () => {
    const unique = async (model) =>
      (await model.collection.indexes()).filter((index) => index.unique).map((index) => Object.keys(index.key)[0]);
    assert.deepEqual((await unique(User)).sort(), ['gucEmail', 'studentId']);
    assert.deepEqual(await unique(RefreshToken), ['tokenHash']);
  });

  it('seeded the accounts with bcrypt hashes, not plain passwords', SLOW, async () => {
    for (const user of Object.values(users)) {
      const stored = await storedUser(user);
      assert.match(stored.password, /^\$2[aby]\$10\$.{53}$/);
    }
  });
});

describe('POST /api/auth/login', () => {
  for (const role of ROLES) {
    it(`logs in as ${role} and returns exactly { accessToken, user }`, SLOW, async () => {
      const user = users[role];
      assert.match(user.gucEmail, role === 'student' ? /^[^@]+@student\.guc\.edu\.eg$/ : /^[^@]+@guc\.edu\.eg$/);

      const res = await sendLogin({ email: user.gucEmail, password: PASSWORD });

      assert.equal(res.status, 200);
      assert.match(res.headers['content-type'], /^application\/json/);
      assert.deepEqual(Object.keys(res.body).sort(), ['accessToken', 'user']);
      assert.equal(typeof res.body.accessToken, 'string');
      assert.deepEqual(res.body.user, { id: user.id, name: user.fullName, email: user.gucEmail, role });
      assert.ok(refreshCookie(res), 'no refresh cookie was set');
    });
  }

  it('keeps the password, its hash and the refresh token out of the body', SLOW, async () => {
    const user = users.student;
    const { res, refreshToken } = await login(user);
    const stored = await storedUser(user);

    assert.deepEqual(allKeys(res.body).sort(), ['accessToken', 'email', 'id', 'name', 'role', 'user']);
    assert.equal(res.text.includes(PASSWORD), false, 'the password is in the body');
    assert.equal(res.text.includes(stored.password), false, 'the password hash is in the body');
    assert.equal(res.text.includes(refreshToken), false, 'the refresh token is in the body');
    assert.notEqual(res.body.accessToken, refreshToken);
  });

  it('sets the refresh cookie as HttpOnly, SameSite=Strict, Path=/api/auth, expiring in 7 days', SLOW, async () => {
    const sentAt = Date.now();
    const { res } = await login(users.advisor);

    assert.equal(res.headers['set-cookie'].length, 1);
    const cookie = refreshCookie(res);
    assert.match(cookie.header, /^refreshToken=[^;]+;/);
    assert.equal(cookie.attributes.httponly, true);
    assert.equal(cookie.attributes.samesite, 'Strict');
    assert.equal(cookie.attributes.path, '/api/auth');
    assert.equal(cookie.attributes.secure, undefined, 'Secure must not be set outside production');
    const drift = Math.abs(cookieExpiry(cookie, sentAt) - (sentAt + SEVEN_DAYS_MS));
    assert.ok(drift < 60_000, `cookie expiry is ${drift} ms away from 7 days`);
  });

  it('adds the Secure flag to the refresh cookie in production', SLOW, async () => {
    await withEnv('NODE_ENV', 'production', async () => {
      const { res } = await login(users.advisor);
      const cookie = refreshCookie(res);
      assert.equal(cookie.attributes.secure, true);
      assert.equal(cookie.attributes.httponly, true);
      assert.equal(cookie.attributes.samesite, 'Strict');
      assert.equal(cookie.attributes.path, '/api/auth');
    });
  });

  it('matches the email case-insensitively', SLOW, async () => {
    for (const user of [users.student, users.administrator]) {
      const res = await sendLogin({ email: user.gucEmail.toUpperCase(), password: PASSWORD });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body.user, publicUser(user));
    }
  });

  it('ignores whitespace around the email', SLOW, async () => {
    const user = users.coordinator;
    const res = await sendLogin({ email: `  \t${user.gucEmail} \n`, password: PASSWORD });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.user, publicUser(user));
  });

  it('does not trim the password', SLOW, async () => {
    const user = await createUser('advisor', { password: '  spaced out  ' });
    assert.equal((await sendLogin({ email: user.gucEmail, password: '  spaced out  ' })).status, 200);
    assertError(await sendLogin({ email: user.gucEmail, password: 'spaced out' }), 401, 'Invalid email or password');
  });

  it('ignores extra fields such as a role in the body', SLOW, async () => {
    const user = users.student;
    const res = await sendLogin({
      email: user.gucEmail,
      password: PASSWORD,
      role: 'administrator',
      isActive: true,
      id: users.administrator.id,
    });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.user, publicUser(user));
    assert.equal(jwt.decode(res.body.accessToken).sub, user.id);
  });

  it('answers a wrong password and an unknown email with the same 401', SLOW, async () => {
    const wrongPassword = await sendLogin({ email: users.student.gucEmail, password: 'not-the-password' });
    const unknownStudent = await sendLogin({ email: 'nobody@student.guc.edu.eg', password: PASSWORD });
    const unknownStaff = await sendLogin({ email: 'nobody@guc.edu.eg', password: PASSWORD });

    for (const res of [wrongPassword, unknownStudent, unknownStaff]) {
      assertError(res, 401, 'Invalid email or password');
      assert.equal(res.headers['set-cookie'], undefined, 'a failed login set a cookie');
    }
    assert.equal(wrongPassword.text, unknownStudent.text);
    assert.equal(wrongPassword.text, unknownStaff.text);
  });

  it('creates no refresh token when the password is wrong', SLOW, async () => {
    const user = await createUser('student');
    assertError(await sendLogin({ email: user.gucEmail, password: `${PASSWORD}x` }), 401);
    assert.equal((await tokenRows({ user: user._id })).length, 0);
  });

  it('answers 403 for a deactivated account when the password is right', SLOW, async () => {
    const user = users.deactivated;
    const res = await sendLogin({ email: user.gucEmail, password: PASSWORD });
    assertError(res, 403, 'Account is deactivated');
    assert.equal(res.headers['set-cookie'], undefined, 'a cookie was set for a deactivated account');
    assert.equal((await tokenRows({ user: user._id })).length, 0);
  });

  it('answers 401 for a deactivated account when the password is wrong', SLOW, async () => {
    const user = users.deactivated;
    const res = await sendLogin({ email: user.gucEmail, password: 'not-the-password' });
    assertError(res, 401, 'Invalid email or password');
    assert.equal(res.headers['set-cookie'], undefined, 'a cookie was set for a deactivated account');
    assert.equal((await tokenRows({ user: user._id })).length, 0);
  });

  it('stops and resumes logins when an account is deactivated and reactivated', SLOW, async () => {
    const user = await createUser('student');
    await login(user);
    await updateUser(user, { isActive: false });
    assertError(await sendLogin({ email: user.gucEmail, password: PASSWORD }), 403, 'Account is deactivated');
    await updateUser(user, { isActive: true });
    await login(user);
  });

  describe('answers 400 for', () => {
    // Bodies are built when the test runs, so they can use the seeded accounts and the real password
    const invalidBodies = [
      ['an empty object', () => ({}), /email[\s\S]*password/],
      ['a missing email', () => ({ password: PASSWORD }), /email/],
      ['a missing password', () => ({ email: users.student.gucEmail }), /password/],
      ['an empty email', () => ({ email: '', password: PASSWORD }), /email/],
      ['an empty password', () => ({ email: users.student.gucEmail, password: '' }), /password/],
      ['a null email', () => ({ email: null, password: PASSWORD }), /email/],
      ['a non-GUC domain', () => ({ email: 'someone@gmail.com', password: PASSWORD }), /email/],
      ['the lookalike x@guc.edu.eg.evil.com', () => ({ email: 'x@guc.edu.eg.evil.com', password: PASSWORD }), /email/],
      ['the lookalike x@notguc.edu.eg', () => ({ email: 'x@notguc.edu.eg', password: PASSWORD }), /email/],
      ['the lookalike x@staff.guc.edu.eg', () => ({ email: 'x@staff.guc.edu.eg', password: PASSWORD }), /email/],
      [
        'the lookalike x@student.guc.edu.eg.co',
        () => ({ email: 'x@student.guc.edu.eg.co', password: PASSWORD }),
        /email/,
      ],
      ['an email with no local part', () => ({ email: '@guc.edu.eg', password: PASSWORD }), /email/],
      ['an email with an embedded space', () => ({ email: 'some one@guc.edu.eg', password: PASSWORD }), /email/],
      [
        'a real email followed by a second address',
        () => ({ email: `${users.student.gucEmail}, x@gmail.com`, password: PASSWORD }),
        /email/,
      ],
      ['a non-string email such as { $ne: null }', () => ({ email: { $ne: null }, password: PASSWORD }), /email/],
      ['an email given as an array', () => ({ email: [users.student.gucEmail], password: PASSWORD }), /email/],
      [
        'a non-string password such as { $ne: null }',
        () => ({ email: users.student.gucEmail, password: { $ne: null } }),
        /password/,
      ],
      ['a numeric password', () => ({ email: users.student.gucEmail, password: 12345678 }), /password/],
      [
        'a password longer than 128 characters',
        () => ({ email: users.student.gucEmail, password: 'p'.repeat(129) }),
        /password/,
      ],
      ['an array instead of an object', () => [{ email: users.student.gucEmail, password: PASSWORD }], /body/],
    ];

    for (const [name, body, message] of invalidBodies) {
      it(name, SLOW, async () => {
        const res = await sendLogin(body());
        assertError(res, 400, message);
        assert.equal(res.headers['set-cookie'], undefined, 'an invalid request set a cookie');
      });
    }

    it('no body at all', SLOW, async () => {
      const res = await api().post(LOGIN);
      assertError(res, 400);
      assert.equal(res.headers['set-cookie'], undefined);
    });

    it('malformed JSON', SLOW, async () => {
      const res = await api()
        .post(LOGIN)
        .set('Content-Type', 'application/json')
        .send(`{"email": "${users.student.gucEmail}", "password": `);
      assertError(res, 400);
      assert.equal(res.headers['set-cookie'], undefined);
    });

    it('a JSON string or null instead of an object', SLOW, async () => {
      for (const raw of ['"just a string"', 'null', '42']) {
        const res = await api().post(LOGIN).set('Content-Type', 'application/json').send(raw);
        assertError(res, 400);
      }
    });

    it('credentials sent as a form instead of JSON', SLOW, async () => {
      const res = await api().post(LOGIN).type('form').send({ email: users.student.gucEmail, password: PASSWORD });
      assertError(res, 400);
      assert.equal(res.headers['set-cookie'], undefined);
    });
  });

  it('issues an HS256 access token for the user that lasts 15 minutes', SLOW, async () => {
    const user = users.coordinator;
    const { accessToken } = await login(user);
    const { header, payload } = jwt.decode(accessToken, { complete: true });

    assert.match(accessToken, /^[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.deepEqual(header, { alg: 'HS256', typ: 'JWT' });
    assert.equal(payload.sub, user.id);
    assert.equal(payload.exp - payload.iat, 900);
    assert.ok(Math.abs(payload.iat - Date.now() / 1000) < 60, 'iat is not the current time');
    assert.doesNotThrow(() => jwt.verify(accessToken, process.env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }));
    assert.throws(
      () => jwt.verify(accessToken, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }),
      /invalid signature/
    );
  });

  it('issues an HS256 refresh token for the user that lasts 7 days', SLOW, async () => {
    const user = users.coordinator;
    const { res, refreshToken } = await login(user);
    const { header, payload } = jwt.decode(refreshToken, { complete: true });

    assert.deepEqual(header, { alg: 'HS256', typ: 'JWT' });
    assert.equal(payload.sub, user.id);
    assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
    assert.doesNotThrow(() => jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }));
    assert.throws(
      () => jwt.verify(refreshToken, process.env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }),
      /invalid signature/
    );
    // The cookie must not outlive, or die before, the token it carries
    assert.ok(Math.abs(cookieExpiry(refreshCookie(res)) - payload.exp * 1000) < 2000);
  });

  it('stores only the SHA-256 hash of the refresh token', SLOW, async () => {
    const user = await createUser('advisor');
    const { refreshToken } = await login(user);
    const rows = await tokenRows({ user: user._id });

    assert.equal(rows.length, 1);
    assert.match(rows[0].tokenHash, /^[0-9a-f]{64}$/);
    assert.equal(rows[0].tokenHash, sha256(refreshToken));
    const stored = JSON.stringify(rows);
    assert.equal(stored.includes(refreshToken), false, 'the raw refresh token is stored');
    assert.equal(stored.includes(refreshToken.split('.')[2]), false, 'the token signature is stored');
    assert.equal(rows[0].expiresAt.getTime(), jwt.decode(refreshToken).exp * 1000);
    assert.equal(rows[0].usedAt ?? null, null);
    assert.equal(rows[0].revokedAt ?? null, null);
  });

  it('gives two logins at the same moment different tokens and separate sessions', SLOW, async () => {
    const user = await createUser('student');
    const [first, second] = await Promise.all([login(user), login(user)]);

    assert.notEqual(first.refreshToken, second.refreshToken);
    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].family, rows[1].family);
    assert.equal((await refreshWith(first.refreshToken)).status, 200);
    assert.equal((await refreshWith(second.refreshToken)).status, 200);
  });
});

describe('GET /api/auth/me and the auth middleware', () => {
  // A hand-signed token is only accepted if it belongs to a live session, so each shared account gets one
  const sessions = {};
  const access = (role, options) => signAccess(users[role].id, { sid: sessions[role], ...options });

  before(async () => {
    for (const role of ROLES) sessions[role] = await startSession(users[role]);
  }, SLOW);

  for (const role of ROLES) {
    it(`returns the ${role} a valid token belongs to`, SLOW, async () => {
      const user = users[role];
      const { accessToken } = await login(user);
      const res = await me(accessToken);
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { user: { id: user.id, name: user.fullName, email: user.gucEmail, role } });
    });
  }

  it('accepts a hand-signed token (the control for the rejections below)', SLOW, async () => {
    const res = await me(access('student'));
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { user: publicUser(users.student) });
  });

  it('accepts the Bearer scheme in any letter case', SLOW, async () => {
    const res = await api().get(ME).set('Authorization', `bearer ${access('student')}`);
    assert.equal(res.status, 200, res.text);
  });

  describe('answers 401 for', () => {
    // Headers are built when the test runs, once the seeded accounts exist
    const rejected = [
      ['a missing Authorization header', () => null],
      ['an empty Authorization header', () => ''],
      [
        'the Basic scheme',
        () => `Basic ${Buffer.from(`${users.student.gucEmail}:${PASSWORD}`).toString('base64')}`,
      ],
      ['a valid token sent under the Basic scheme', () => `Basic ${access('student')}`],
      ['a valid token sent with no scheme', () => access('student')],
      ['the Bearer scheme with no token', () => 'Bearer'],
      ['a garbage token', () => 'Bearer not-a-real-token'],
      ['a garbage token shaped like a JWT', () => 'Bearer aaaa.bbbb.cccc'],
      [
        'a token signed with a different secret',
        () => `Bearer ${access('student', { secret: 'a-different-secret' })}`,
      ],
      [
        'a token signed with the refresh secret',
        () => `Bearer ${access('student', { secret: process.env.JWT_REFRESH_SECRET })}`,
      ],
      ['an unsigned "alg: none" token', () => `Bearer ${unsignedToken(users.student.id)}`],
      ['a token signed with HS512', () => `Bearer ${access('student', { algorithm: 'HS512' })}`],
      [
        'a valid token with its signature cut off',
        () => `Bearer ${access('student').split('.').slice(0, 2).join('.')}.`,
      ],
      [
        'a valid token whose payload was swapped for an administrator',
        () => {
          const [header, , signature] = access('student').split('.');
          const payload = access('administrator').split('.')[1];
          return `Bearer ${header}.${payload}.${signature}`;
        },
      ],
      [
        'a token for a user that does not exist',
        () => `Bearer ${signAccess(new mongoose.Types.ObjectId(), { sid: sessions.student })}`,
      ],
      ['a token that names no session', () => `Bearer ${signAccess(users.student.id)}`],
      [
        'a token whose session does not exist',
        () => `Bearer ${signAccess(users.student.id, { sid: randomUUID() })}`,
      ],
      [
        'a token whose session id is a query object instead of a string',
        () => `Bearer ${signAccess(users.student.id, { sid: { $ne: null } })}`,
      ],
    ];

    for (const [name, header] of rejected) {
      it(name, SLOW, async () => {
        const value = header();
        const req = api().get(ME);
        const res = await (value === null ? req : req.set('Authorization', value));
        assertError(res, 401);
      });
    }

    it('a refresh token presented as an access token', SLOW, async () => {
      const { refreshToken } = await login(users.student);
      assertError(await me(refreshToken), 401);
    });

    it('a valid token sent anywhere but the Authorization header', SLOW, async () => {
      const token = access('student');
      assertError(await api().get(`${ME}?access_token=${token}&token=${token}`), 401);
      assertError(await api().get(ME).set('Cookie', `accessToken=${token}; token=${token}`), 401);
    });
  });

  it('still accepts an access token that expired 30 seconds ago (60 second leeway)', SLOW, async () => {
    const token = access('advisor', { expiresIn: -30 });
    assert.ok(jwt.decode(token).exp < Date.now() / 1000, 'the crafted token is not expired');
    const res = await me(token);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { user: publicUser(users.advisor) });
  });

  it('rejects an access token that expired 90 seconds ago', SLOW, async () => {
    assertError(await me(access('advisor', { expiresIn: -90 })), 401);
  });

  it('rejects a still-valid token as soon as the account is deactivated', SLOW, async () => {
    const user = await createUser('student');
    const { accessToken } = await login(user);
    assert.equal((await me(accessToken)).status, 200);

    await updateUser(user, { isActive: false });
    assertError(await me(accessToken), 401);

    await updateUser(user, { isActive: true });
    assert.equal((await me(accessToken)).status, 200);
  });

  it('ties the access token to its login session and keeps that session across a refresh', SLOW, async () => {
    const user = await createUser('student');
    const first = await login(user);
    const { family } = await tokenRow(first.refreshToken);
    assert.equal(jwt.decode(first.accessToken).sid, family);

    const refreshed = await refreshWith(first.refreshToken);
    assert.equal(refreshed.status, 200, refreshed.text);
    assert.equal(jwt.decode(refreshed.body.accessToken).sid, family);
    assert.equal((await me(refreshed.body.accessToken)).status, 200);
  });

  it('rejects the access token on the very next request after logout', SLOW, async () => {
    const user = await createUser('student');
    const { accessToken, refreshToken } = await login(user);
    assert.equal((await me(accessToken)).status, 200);

    assert.equal((await logoutWith(refreshToken)).status, 204);
    assertError(await me(accessToken), 401);
  });

  it('keeps the access token of a second session working when the first logs out', SLOW, async () => {
    const user = await createUser('advisor');
    const first = await login(user);
    const second = await login(user);

    assert.equal((await logoutWith(first.refreshToken)).status, 204);
    assertError(await me(first.accessToken), 401);
    assert.equal((await me(second.accessToken)).status, 200);
  });

  it('rejects every access token of a session once a used refresh token is replayed', SLOW, async () => {
    const user = await createUser('student');
    const first = await login(user);
    const rotated = await refreshWith(first.refreshToken);
    assert.equal(rotated.status, 200, rotated.text);
    const tokens = [first.accessToken, rotated.body.accessToken];
    for (const token of tokens) assert.equal((await me(token)).status, 200);

    assertError(await refreshWith(first.refreshToken), 401);
    for (const token of tokens) assertError(await me(token), 401);
  });

  it('rejects the access token once a refresh attempt found the account deactivated', SLOW, async () => {
    const user = await createUser('coordinator');
    const { accessToken, refreshToken } = await login(user);

    await updateUser(user, { isActive: false });
    assertError(await refreshWith(refreshToken), 403);
    // Reactivating the account does not bring the ended session back; a new login is needed
    await updateUser(user, { isActive: true });
    assertError(await me(accessToken), 401);
    assert.equal((await me((await login(user)).accessToken)).status, 200);
  });

  it('reports a role change on the very next request', SLOW, async () => {
    const user = await createUser('advisor');
    const { accessToken } = await login(user);
    assert.equal((await me(accessToken)).body.user.role, 'advisor');

    await updateUser(user, { role: 'coordinator' });
    assert.equal((await me(accessToken)).body.user.role, 'coordinator');
  });
});

describe('requireRole', () => {
  // The middleware is not attached to any route yet, so it is exercised on a small app of its own
  const guarded = express();
  const whoAmI = (req, res) => res.json({ role: req.user.role });
  guarded.get('/admin-only', auth, requireRole('administrator'), whoAmI);
  guarded.get('/staff', auth, requireRole('advisor', 'coordinator'), whoAmI);
  guarded.use(errorHandler);

  const tokens = {};
  const get = (path, role) => api(guarded).get(path).set('Authorization', `Bearer ${tokens[role]}`);

  before(async () => {
    for (const role of ROLES) tokens[role] = (await login(users[role])).accessToken;
  }, VERY_SLOW);

  it('is the same function whether imported from auth.js or requireRole.js', () => {
    assert.equal(requireRole, requireRoleItself);
  });

  it('lets the allowed role through', SLOW, async () => {
    const res = await get('/admin-only', 'administrator');
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body, { role: 'administrator' });
  });

  for (const role of ['student', 'advisor', 'coordinator']) {
    it(`answers 403 { message: "Forbidden" } to the ${role} role on an administrator-only route`, SLOW, async () => {
      assertError(await get('/admin-only', role), 403, 'Forbidden');
    });
  }

  it('lets every one of several allowed roles through', SLOW, async () => {
    for (const role of ['advisor', 'coordinator']) {
      const res = await get('/staff', role);
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(res.body, { role });
    }
  });

  it('answers 403 to the roles left out of a list of several', SLOW, async () => {
    for (const role of ['student', 'administrator']) {
      assertError(await get('/staff', role), 403, 'Forbidden');
    }
  });

  it('answers 401, not 403, when the request is not authenticated', SLOW, async () => {
    assertError(await api(guarded).get('/admin-only'), 401);
    assertError(await api(guarded).get('/admin-only').set('Authorization', 'Bearer garbage'), 401);
    assertError(await api(guarded).get('/staff'), 401);
  });

  it('answers 401 once an allowed account is deactivated', SLOW, async () => {
    const user = await createUser('administrator');
    const { accessToken } = await login(user);
    const call = () => api(guarded).get('/admin-only').set('Authorization', `Bearer ${accessToken}`);
    assert.equal((await call()).status, 200);
    await updateUser(user, { isActive: false });
    assertError(await call(), 401);
  });
});

describe('POST /api/auth/refresh', () => {
  it('returns a new access token, the user and a different refresh cookie', SLOW, async () => {
    const user = await createUser('student');
    const first = await login(user);
    const sentAt = Date.now();

    const res = await refreshWith(first.refreshToken);

    assert.equal(res.status, 200, res.text);
    assert.deepEqual(allKeys(res.body).sort(), ['accessToken', 'email', 'id', 'name', 'role', 'user']);
    assert.deepEqual(res.body.user, publicUser(user));

    assert.equal(res.headers['set-cookie'].length, 1);
    const cookie = refreshCookie(res);
    assert.notEqual(cookie.value, first.refreshToken);
    assert.equal(cookie.attributes.httponly, true);
    assert.equal(cookie.attributes.samesite, 'Strict');
    assert.equal(cookie.attributes.path, '/api/auth');
    assert.equal(cookie.attributes.secure, undefined);
    assert.ok(Math.abs(cookieExpiry(cookie, sentAt) - (sentAt + SEVEN_DAYS_MS)) < 60_000);
    assert.equal(res.text.includes(cookie.value), false, 'the new refresh token is in the body');
    assert.equal(res.text.includes(first.refreshToken), false, 'the old refresh token is in the body');

    const access = jwt.decode(res.body.accessToken);
    assert.equal(access.sub, user.id);
    assert.equal(access.exp - access.iat, ACCESS_TTL);
    const refreshed = jwt.decode(cookie.value);
    assert.equal(refreshed.sub, user.id);
    assert.equal(refreshed.exp - refreshed.iat, REFRESH_TTL);

    const meRes = await me(res.body.accessToken);
    assert.equal(meRes.status, 200, meRes.text);
    assert.deepEqual(meRes.body, { user: publicUser(user) });
  });

  it('ignores a request body and reads only the cookie', SLOW, async () => {
    const user = await createUser('advisor');
    const { refreshToken, accessToken } = await login(user);

    assertError(await api().post(REFRESH).send({ refreshToken }), 401);
    assertError(await api().post(REFRESH).set('Authorization', `Bearer ${refreshToken}`), 401);
    assertError(await api().post(REFRESH).set('Authorization', `Bearer ${accessToken}`), 401);
    // None of those attempts may have spent the token
    assert.equal((await refreshWith(refreshToken)).status, 200);
  });

  it('rejects the old refresh token once it has been used', SLOW, async () => {
    const user = await createUser('student');
    const { refreshToken } = await login(user);
    assert.equal((await refreshWith(refreshToken)).status, 200);

    const replay = await refreshWith(refreshToken);
    assertError(replay, 401);
    assert.equal(replay.headers['set-cookie'], undefined, 'a rejected refresh set a cookie');
  });

  it('keeps one session alive across several refreshes', SLOW, async () => {
    const user = await createUser('coordinator');
    const issued = [(await login(user)).refreshToken];
    for (let i = 0; i < 3; i += 1) {
      const res = await refreshWith(issued.at(-1));
      assert.equal(res.status, 200, res.text);
      issued.push(refreshCookie(res).value);
    }

    assert.equal(new Set(issued).size, 4, 'a refresh token was issued twice');
    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 4);
    assert.equal(new Set(rows.map((row) => row.family)).size, 1, 'a refresh started a new session family');
    assert.deepEqual(rows.map((row) => row.tokenHash), issued.map(sha256));
    assert.deepEqual(rows.map((row) => Boolean(row.usedAt)), [true, true, true, false]);
    assert.ok(rows.every((row) => !row.revokedAt));
  });

  it('stores the rotated token as a SHA-256 hash, never raw', SLOW, async () => {
    const user = await createUser('advisor');
    const first = (await login(user)).refreshToken;
    const second = refreshCookie(await refreshWith(first)).value;

    const stored = JSON.stringify(await tokenRows({ user: user._id }));
    for (const token of [first, second]) {
      assert.ok(stored.includes(sha256(token)), 'a token hash is missing');
      assert.equal(stored.includes(token), false, 'a raw refresh token is stored');
      assert.equal(stored.includes(token.split('.')[2]), false, 'a token signature is stored');
    }
  });

  it('revokes the whole session when a used refresh token is replayed', SLOW, async () => {
    const user = await createUser('student');
    const tokenA = (await login(user)).refreshToken;
    const rotated = await refreshWith(tokenA);
    assert.equal(rotated.status, 200, rotated.text);
    const tokenB = refreshCookie(rotated).value;

    assertError(await refreshWith(tokenA), 401);
    assertError(await refreshWith(tokenB), 401);

    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 2, 'a token was issued after the replay');
    assert.ok(rows.every((row) => row.revokedAt), 'a token of the session was left unrevoked');
  });

  it('leaves the account able to log in again after a session was revoked', SLOW, async () => {
    const user = await createUser('student');
    const tokenA = (await login(user)).refreshToken;
    assert.equal((await refreshWith(tokenA)).status, 200);
    assertError(await refreshWith(tokenA), 401);

    const fresh = await login(user);
    assert.equal((await refreshWith(fresh.refreshToken)).status, 200);
  });

  for (const simultaneous of [2, 5]) {
    it(`never lets ${simultaneous} simultaneous refreshes both succeed, and ends the session`, VERY_SLOW, async (t) => {
      const user = await createUser('student');
      const rounds = 8;
      let roundsWithAWinner = 0;

      for (let round = 1; round <= rounds; round += 1) {
        const original = (await login(user)).refreshToken;
        const { family } = await tokenRow(original);

        const responses = await Promise.all(Array.from({ length: simultaneous }, () => refreshWith(original)));

        const statuses = responses.map((res) => res.status).sort();
        const winners = responses.filter((res) => res.status === 200);
        const losers = responses.filter((res) => res.status !== 200);
        assert.ok(winners.length <= 1, `round ${round}: ${winners.length} requests succeeded (${statuses})`);
        assert.ok(losers.length >= 1, `round ${round}: no request was rejected (${statuses})`);
        for (const res of losers) {
          assertError(res, 401);
          assert.equal(res.headers['set-cookie'], undefined, 'a rejected refresh set a cookie');
        }
        roundsWithAWinner += winners.length;

        // The end state must not depend on timing: every token of that session is now useless.
        // The winner's token goes first, so replaying the original here cannot be what revokes it.
        const issued = [...winners.map((res) => refreshCookie(res).value), original];
        for (const token of issued) {
          assertError(await refreshWith(token), 401);
        }
        const rows = await tokenRows({ family });
        assert.equal(rows.length, issued.length, `round ${round}: unexpected number of tokens in the session`);
        assert.ok(rows.every((row) => row.revokedAt), `round ${round}: a token of the session was left unrevoked`);
      }
      t.diagnostic(`${roundsWithAWinner} of ${rounds} rounds had one 200; the rest were all 401`);
    });
  }

  it('ends the session even when the winning token is stored after the loser revoked it', SLOW, async (t) => {
    const user = await createUser('student');
    const original = (await login(user)).refreshToken;
    const { family } = await tokenRow(original);

    // Storing a new token is slowed down, so the loser's revocation always lands before the winner's row
    // exists: the one ordering in which that row would otherwise be left unrevoked
    const create = RefreshToken.create;
    t.mock.method(RefreshToken, 'create', async function delayedCreate(...args) {
      await delay(1000);
      return create.apply(this, args);
    });
    const responses = await Promise.all([refreshWith(original), refreshWith(original)]);
    t.mock.restoreAll();

    const winners = responses.filter((res) => res.status === 200);
    const losers = responses.filter((res) => res.status !== 200);
    assert.ok(winners.length <= 1, `${winners.length} requests succeeded`);
    assert.ok(losers.length >= 1, 'no request was rejected');
    for (const res of losers) assertError(res, 401);

    let outcome = 'both requests were rejected';
    for (const res of winners) {
      const token = refreshCookie(res).value;
      // Reported, not asserted: it shows whether this run really produced the dangerous ordering
      const unmarked = !(await tokenRow(token)).revokedAt;
      outcome = unmarked
        ? "one request won; its row was stored, unrevoked, after the loser's revocation"
        : "one request won; its row was already revoked by the loser's revocation";
      assertError(await refreshWith(token), 401);
    }
    assertError(await refreshWith(original), 401);
    const rows = await tokenRows({ family });
    assert.equal(rows.length, 1 + winners.length);
    assert.ok(rows.every((row) => row.revokedAt), 'a token of the session was left unrevoked');
    t.diagnostic(outcome);
  });

  it('accepts a hand-signed token with a stored row (the control for the cases below)', SLOW, async () => {
    const user = await createUser('advisor');
    const res = await refreshWith(await signRefresh(user));
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.user, publicUser(user));
  });

  it('rejects a token whose row was created in an already revoked session', SLOW, async () => {
    const user = await createUser('advisor');
    const { refreshToken } = await login(user);
    const { family } = await tokenRow(refreshToken);
    assert.equal((await logoutWith(refreshToken)).status, 204);

    // Validly signed, never used and not marked revoked itself: only its family gives it away
    const late = await signRefresh(user, { family });
    const lateRow = await tokenRow(late);
    assert.equal(lateRow.usedAt ?? null, null);
    assert.equal(lateRow.revokedAt ?? null, null);

    const res = await refreshWith(late);
    assertError(res, 401);
    assert.equal(res.headers['set-cookie'], undefined, 'a rejected refresh set a cookie');

    const rows = await tokenRows({ family });
    assert.equal(rows.length, 2, 'a token was issued in a revoked session');
    assert.ok(rows.every((row) => row.revokedAt), 'the late token was not marked revoked');
    assertError(await refreshWith(late), 401);
  });

  describe('answers 401 for', () => {
    it('a missing cookie', SLOW, async () => {
      const res = await api().post(REFRESH);
      assertError(res, 401);
      assert.equal(res.headers['set-cookie'], undefined);
    });

    it('a garbage cookie', SLOW, async () => {
      for (const value of ['garbage', 'aaaa.bbbb.cccc', '']) {
        assertError(await refreshWith(value), 401);
      }
    });

    it('a cookie holding JSON instead of a token', SLOW, async () => {
      const value = encodeURIComponent('j:{"sub":"x"}');
      assertError(await refreshWith(value), 401);
    });

    it('an access token sent as the refresh cookie', SLOW, async () => {
      const { accessToken } = await login(users.student);
      assertError(await refreshWith(accessToken), 401);
    });

    it('a token signed with the access secret, even with a stored row', SLOW, async () => {
      const user = await createUser('advisor');
      const token = await signRefresh(user, { secret: process.env.JWT_ACCESS_SECRET });
      assert.ok(await tokenRow(token), 'the row for the crafted token is missing');
      assertError(await refreshWith(token), 401);
    });

    it('an unsigned "alg: none" token, even with a stored row', SLOW, async () => {
      const user = await createUser('advisor');
      const token = unsignedToken(user.id);
      assertTestDb();
      await RefreshToken.create({
        user: user._id,
        family: 'unsigned-token-family',
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + SEVEN_DAYS_MS),
      });
      assertError(await refreshWith(token), 401);
    });

    it('a validly signed token that has no row in the database', SLOW, async () => {
      const user = await createUser('advisor');
      const token = await signRefresh(user, { store: false });
      assert.equal(await tokenRow(token), null);
      assertError(await refreshWith(token), 401);
      assert.equal((await tokenRows({ user: user._id })).length, 0);
    });
  });

  it('still accepts a refresh token that expired 30 seconds ago (60 second leeway)', SLOW, async () => {
    const user = await createUser('student');
    const token = await signRefresh(user, { expiresIn: -30 });
    assert.ok(jwt.decode(token).exp < Date.now() / 1000, 'the crafted token is not expired');

    const res = await refreshWith(token);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.user, publicUser(user));
    assert.notEqual(refreshCookie(res).value, token);
  });

  it('rejects a refresh token that expired 90 seconds ago', SLOW, async () => {
    const user = await createUser('student');
    const token = await signRefresh(user, { expiresIn: -90 });
    assert.ok(await tokenRow(token), 'the row for the crafted token is missing');

    const res = await refreshWith(token);
    assertError(res, 401);
    assert.equal(res.headers['set-cookie'], undefined);
    assert.equal((await tokenRows({ user: user._id })).length, 1, 'an expired token was exchanged');
  });

  it('answers 403 for a deactivated account and revokes that session', SLOW, async () => {
    const user = await createUser('student');
    const tokenA = (await login(user)).refreshToken;
    const tokenB = refreshCookie(await refreshWith(tokenA)).value;
    await updateUser(user, { isActive: false });

    const res = await refreshWith(tokenB);
    assertError(res, 403, 'Account is deactivated');
    assert.equal(res.headers['set-cookie'], undefined, 'a cookie was set for a deactivated account');

    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 2, 'a token was issued to a deactivated account');
    assert.ok(rows.every((row) => row.revokedAt), 'a token of the session was left unrevoked');

    // Reactivating the account must not bring the revoked session back
    await updateUser(user, { isActive: true });
    assertError(await refreshWith(tokenB), 401);
    assertError(await refreshWith(tokenA), 401);
  });
});

describe('POST /api/auth/logout', () => {
  // A cleared cookie has an empty value, an expiry in the past and the same path it was set with
  function assertCookieCleared(res) {
    const cookie = refreshCookie(res);
    assert.ok(cookie, 'no Set-Cookie header clears the refresh cookie');
    assert.equal(cookie.value, '');
    assert.ok(cookieExpiry(cookie) <= Date.now(), 'the cleared cookie does not expire in the past');
    assert.equal(cookie.attributes.path, '/api/auth');
  }

  it('answers 204, clears the cookie and ends the session', SLOW, async () => {
    const user = await createUser('student');
    const { refreshToken } = await login(user);

    const res = await logoutWith(refreshToken);

    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    assertCookieCleared(res);
    assertError(await refreshWith(refreshToken), 401);
    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 1);
    assert.ok(rows[0].revokedAt, 'the session was not revoked');
  });

  it('answers 204 with no cookie', SLOW, async () => {
    const res = await api().post(LOGOUT);
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
    assertCookieCleared(res);
  });

  it('answers 204 with a garbage cookie', SLOW, async () => {
    for (const value of ['garbage', 'aaaa.bbbb.cccc', encodeURIComponent('j:{"sub":"x"}')]) {
      const res = await logoutWith(value);
      assert.equal(res.status, 204);
      assertCookieCleared(res);
    }
  });

  it('answers 204 when called twice', SLOW, async () => {
    const user = await createUser('advisor');
    const { refreshToken } = await login(user);
    for (let call = 0; call < 2; call += 1) {
      const res = await logoutWith(refreshToken);
      assert.equal(res.status, 204);
      assertCookieCleared(res);
    }
    assertError(await refreshWith(refreshToken), 401);
  });

  it('leaves a second session of the same user working', SLOW, async () => {
    const user = await createUser('coordinator');
    const laptop = await login(user);
    const phone = await login(user);

    assert.equal((await logoutWith(laptop.refreshToken)).status, 204);

    assertError(await refreshWith(laptop.refreshToken), 401);
    const res = await refreshWith(phone.refreshToken);
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.user, publicUser(user));
  });

  it('ends the session even when given a token that was already rotated', SLOW, async () => {
    const user = await createUser('student');
    const tokenA = (await login(user)).refreshToken;
    const tokenB = refreshCookie(await refreshWith(tokenA)).value;

    assert.equal((await logoutWith(tokenA)).status, 204);

    assertError(await refreshWith(tokenB), 401);
  });

  it('ignores a request body', SLOW, async () => {
    const user = await createUser('student');
    const { refreshToken } = await login(user);
    assert.equal((await api().post(LOGOUT).send({ refreshToken })).status, 204);
    // The token in the body was not read, so the session is still alive
    assert.equal((await refreshWith(refreshToken)).status, 200);
  });
});

describe('cross-cutting behaviour', () => {
  it('answers unknown routes and wrong methods with 404 { message: "Not Found" }', SLOW, async () => {
    const requests = [
      ['get', '/nope'],
      ['get', '/api/nope'],
      ['get', '/api/auth'],
      ['post', '/api/auth/nope'],
      ['post', '/api/auth/signup'],
      ['get', LOGIN],
      ['get', REFRESH],
      ['get', LOGOUT],
      ['post', ME],
      ['delete', LOGOUT],
    ];
    for (const [method, path] of requests) {
      assertError(await api()[method](path), 404, 'Not Found');
    }
  });

  it('uses the { message } shape for every kind of error', SLOW, async () => {
    assertError(await sendLogin({}), 400);
    assertError(await api().post(LOGIN).set('Content-Type', 'application/json').send('{'), 400);
    assertError(await sendLogin({ email: users.student.gucEmail, password: 'not-the-password' }), 401);
    assertError(await api().get(ME), 401);
    assertError(await api().post(REFRESH), 401);
    assertError(await sendLogin({ email: users.deactivated.gucEmail, password: PASSWORD }), 403);
    assertError(await api().get('/api/nope'), 404);
  });

  it('allows credentialed requests from another origin', SLOW, async () => {
    const success = await sendLogin({ email: users.student.gucEmail, password: PASSWORD }).set('Origin', ORIGIN);
    const failure = await api().get(ME).set('Origin', ORIGIN);
    assert.equal(success.status, 200);
    assert.equal(failure.status, 401);
    for (const res of [success, failure]) {
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
      // A wildcard is not allowed together with credentials, so the origin itself must be echoed
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
    }
  });

  it('answers the CORS preflight for a JSON login', SLOW, async () => {
    const res = await api()
      .options(LOGIN)
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization');
    assert.ok([200, 204].includes(res.status), `preflight answered ${res.status}`);
    assert.equal(res.headers['access-control-allow-credentials'], 'true');
    assert.equal(res.headers['access-control-allow-origin'], ORIGIN);
    assert.match(res.headers['access-control-allow-methods'], /POST/);
    assert.match(res.headers['access-control-allow-headers'], /content-type/i);
    assert.match(res.headers['access-control-allow-headers'], /authorization/i);
  });

  it('allows only the origins listed in CLIENT_ORIGIN when it is set', SLOW, async () => {
    await withEnv('CLIENT_ORIGIN', `${ORIGIN}, https://timeplex.example`, async () => {
      for (const origin of [ORIGIN, 'https://timeplex.example']) {
        const res = await api().get(ME).set('Origin', origin);
        assert.equal(res.headers['access-control-allow-origin'], origin);
        assert.equal(res.headers['access-control-allow-credentials'], 'true');
      }
      const res = await api().get(ME).set('Origin', 'https://evil.example');
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    });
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
