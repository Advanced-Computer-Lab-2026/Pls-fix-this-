// API tests for requirement 1 of the sheet, "log in using my GUC email and password", run against
// Timeplex_test. tests/auth.api.test.js already covers the mechanics of login, /me, refresh and logout
// in depth. This file covers what the requirement text adds to that: the five actors (a Normal and an
// Advising Student are separate actors), the email-domain rule in both directions, "there is no
// sign-up" on any module, and "only active accounts may log in" for every actor.
// Expected bodies and messages are written out from DOCUMENTATION.md sections 1.2 and 2.1.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import app from '../src/app.js';
import User from '../src/modules/users/user.model.js';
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
  storedUser,
  tokenRows,
  updateUser,
} from './helpers/authFixtures.js';
import { mockResend, outbox } from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const LOGIN = '/api/auth/login';
const STUDENT_DOMAIN = '@student.guc.edu.eg';
const STAFF_DOMAIN = '@guc.edu.eg';

const WRONG_LOGIN = 'Invalid email or password';
const DEACTIVATED = 'Account is deactivated';
const NOT_A_GUC_EMAIL = 'email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)';

// The five actors on the sheet. The database has four roles: the two kinds of student share the role
// "student" and differ only in studentType.
const ACTORS = [
  {
    actor: 'Normal Student',
    slug: 'normal.student',
    role: 'student',
    domain: STUDENT_DOMAIN,
    otherDomain: STAFF_DOMAIN,
    fields: { studentType: 'normal' },
  },
  {
    actor: 'Advising Student',
    slug: 'advising.student',
    role: 'student',
    domain: STUDENT_DOMAIN,
    otherDomain: STAFF_DOMAIN,
    fields: { studentType: 'advising' },
  },
  { actor: 'Advisor', slug: 'advisor', role: 'advisor', domain: STAFF_DOMAIN, otherDomain: STUDENT_DOMAIN, fields: {} },
  {
    actor: 'Coordinator',
    slug: 'coordinator',
    role: 'coordinator',
    domain: STAFF_DOMAIN,
    otherDomain: STUDENT_DOMAIN,
    fields: {},
  },
  {
    actor: 'Administrator',
    slug: 'administrator',
    role: 'administrator',
    domain: STAFF_DOMAIN,
    otherDomain: STUDENT_DOMAIN,
    fields: {},
  },
];
const ADVISOR = ACTORS[2];

// "a Coordinator", "an Advisor": test names are read by people
const a = ({ actor }) => `${/^[AEIOU]/.test(actor) ? 'an' : 'a'} ${actor}`;

let serial = 0;

// A new account for one actor, plus the user object the contract promises for it on login, refresh
// and /me. That object is built from the values given here, not read back from the application.
async function createActor({ actor, slug, role, domain, fields }, overrides = {}) {
  serial += 1;
  const fullName = overrides.fullName ?? `${actor} ${serial}`;
  const gucEmail = overrides.gucEmail ?? `${slug}.${serial}${domain}`;
  const user = await createUser(role, { ...fields, ...overrides, fullName, gucEmail });
  return { user, local: gucEmail.split('@')[0], sessionUser: { id: user.id, name: fullName, email: gucEmail, role } };
}

const sendLogin = (body) => api().post(LOGIN).send(body);

function assertNoSession(res) {
  assert.equal(res.headers['set-cookie'], undefined, 'a refused login set a cookie');
  assert.equal(res.body.accessToken, undefined, 'a refused login returned an access token');
}

// A 200 from login or refresh: exactly { accessToken, user }, with the refresh token in a cookie only
function assertSession(res, sessionUser) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
  assert.match(String(res.body.accessToken), /^[\w-]+\.[\w-]+\.[\w-]+$/, 'accessToken is not a JWT');
  assert.deepEqual(res.body, { accessToken: res.body.accessToken, user: sessionUser });
  const cookie = refreshCookie(res);
  assert.ok(cookie, 'no refresh cookie was set');
  return { accessToken: res.body.accessToken, refreshToken: cookie.value };
}

// Every stored account, password hash and timestamps included, in a form deepEqual can compare
async function accountsSnapshot() {
  assertTestDb();
  return JSON.parse(JSON.stringify(await User.find().select('+password').sort({ _id: 1 }).lean()));
}

function accountExists(gucEmail) {
  assertTestDb();
  return User.exists({ gucEmail });
}

// The administrator who deactivates and reactivates accounts in these tests; never changed itself
let registrarToken;

// Through the API on purpose: this is the only way an account's active flag changes in the running system
async function setActive(target, isActive) {
  const res = await api()
    .patch(`/api/users/${target.id}/status`)
    .set('Authorization', `Bearer ${registrarToken}`)
    .send({ isActive });
  assert.equal(res.status, 200, `PATCH /api/users/:id/status { isActive: ${isActive} } answered ${res.status}: ${res.text}`);
  assert.equal((await storedUser(target)).isActive, isActive, 'the stored active flag did not change');
}

// Express does not keep the path a router is mounted on, so the mount paths are read from the two
// files that mount routers and each router is asked which of them it answers to
function mountPaths() {
  return ['../src/app.js', '../src/routes.js'].flatMap((file) =>
    [
      ...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(
        /^\s*(?:app|router)\.use\(\s*['"`](\/[^'"`]*)['"`]/gm
      ),
    ].map((found) => found[1])
  );
}

// Every route the application has registered, on every module, as { method, path }
function registeredRoutes(router = app.router, prefix = '', mounts = mountPaths()) {
  const routes = [];
  for (const layer of router.stack) {
    if (layer.route) {
      assert.equal(typeof layer.route.path, 'string', `a route under "${prefix}" is not declared with a plain path`);
      const methods = Object.keys(layer.route.methods).flatMap((method) =>
        method === '_all' ? ['get', 'post', 'put', 'patch', 'delete'] : [method]
      );
      const path = `${prefix}${layer.route.path === '/' ? '' : layer.route.path}`;
      for (const method of methods) routes.push({ method, path });
    } else if (Array.isArray(layer.handle?.stack)) {
      let mount = '';
      if (!layer.slash) {
        const answersTo = mounts.filter((path) => layer.matchers.some((match) => match(`${path}/x`)?.path === path));
        assert.equal(answersTo.length, 1, `cannot tell where a router under "${prefix}" is mounted`);
        [mount] = answersTo;
      }
      routes.push(...registeredRoutes(layer.handle, prefix + mount, mounts));
    }
  }
  return routes;
}

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  const registrar = await createUser('administrator', { fullName: 'Registrar', gucEmail: 'registrar@guc.edu.eg' });
  registrarToken = (await login(registrar)).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('each actor on the sheet logs in with their GUC email and password', () => {
  for (const def of ACTORS) {
    it(`logs ${a(def)} in, and the session works on /me and /refresh`, SLOW, async () => {
      const { user, sessionUser } = await createActor(def);
      const stored = await storedUser(user);
      assert.equal(stored.role, def.role);
      assert.equal(stored.studentType, def.fields.studentType, 'the account is not the kind of student this test names');
      assert.equal(sessionUser.email.endsWith(def.domain), true);

      const first = assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);

      const mine = await me(first.accessToken);
      assert.equal(mine.status, 200, mine.text);
      assert.deepEqual(mine.body, { user: sessionUser });

      const second = assertSession(await refreshWith(first.refreshToken), sessionUser);
      assert.notEqual(second.refreshToken, first.refreshToken, 'refresh did not issue a new refresh token');
      const again = await me(second.accessToken);
      assert.equal(again.status, 200, again.text);
      assert.deepEqual(again.body, { user: sessionUser });
    });
  }

  it('gives each of two accounts its own identity when both are logged in at once', SLOW, async () => {
    const normal = await createActor(ACTORS[0]);
    const advising = await createActor(ACTORS[1]);

    const one = assertSession(
      await sendLogin({ email: normal.sessionUser.email, password: PASSWORD }),
      normal.sessionUser
    );
    const two = assertSession(
      await sendLogin({ email: advising.sessionUser.email, password: PASSWORD }),
      advising.sessionUser
    );

    assert.deepEqual((await me(one.accessToken)).body, { user: normal.sessionUser });
    assert.deepEqual((await me(two.accessToken)).body, { user: advising.sessionUser });
    assert.deepEqual((await refreshWith(one.refreshToken)).body.user, normal.sessionUser);
    assert.deepEqual((await refreshWith(two.refreshToken)).body.user, advising.sessionUser);
  });

  it('cannot be pointed at another account by naming it in the query string or the body', SLOW, async () => {
    const mine = await createActor(ACTORS[0]);
    const other = await createActor(ACTORS[4]);
    // Every way a request could name the administrator instead of the student who is logging in
    const naming = {
      id: other.user.id,
      userId: other.user.id,
      sub: other.user.id,
      email: other.sessionUser.email,
      gucEmail: other.sessionUser.email,
      role: 'administrator',
    };
    const beforeOther = JSON.parse(JSON.stringify(await storedUser(other.user)));

    const loggedIn = await api()
      .post(LOGIN)
      .query(naming)
      .send({ ...naming, email: mine.sessionUser.email, password: PASSWORD });
    const session = assertSession(loggedIn, mine.sessionUser);

    const who = await api().get('/api/auth/me').query(naming).set('Authorization', `Bearer ${session.accessToken}`);
    assert.equal(who.status, 200, who.text);
    assert.deepEqual(who.body, { user: mine.sessionUser });

    const refreshed = await refreshWith(session.refreshToken).query(naming).send(naming);
    assertSession(refreshed, mine.sessionUser);

    // Credentials in the query string are not a login at all
    const inQuery = await api().post(LOGIN).query({ email: other.sessionUser.email, password: PASSWORD });
    assertError(inQuery, 400, '"body" is required');
    assertNoSession(inQuery);

    assert.equal((await tokenRows({ user: other.user._id })).length, 0, 'a session was created for the other account');
    assert.deepEqual(JSON.parse(JSON.stringify(await storedUser(other.user))), beforeOther);
  });
});

describe('the email and the password must both be mine', () => {
  for (const def of ACTORS) {
    it(`refuses ${a(def)} who types their name under the other GUC domain`, SLOW, async () => {
      const { user, local } = await createActor(def);

      const res = await sendLogin({ email: `${local}${def.otherDomain}`, password: PASSWORD });

      assertError(res, 401, WRONG_LOGIN);
      assertNoSession(res);
      assert.equal((await tokenRows({ user: user._id })).length, 0, 'a session was created for the account');
    });
  }

  it('keeps a student and a staff member with the same name before the @ apart', SLOW, async () => {
    serial += 1;
    const local = `omar.said.${serial}`;
    const student = await createActor(ACTORS[1], {
      fullName: 'Omar Said (student)',
      gucEmail: `${local}${STUDENT_DOMAIN}`,
      password: 'Student-Secret-1!',
    });
    const staff = await createActor(ADVISOR, {
      fullName: 'Omar Said (advisor)',
      gucEmail: `${local}${STAFF_DOMAIN}`,
      password: 'Advisor-Secret-2!',
    });

    assertSession(await sendLogin({ email: `${local}${STUDENT_DOMAIN}`, password: 'Student-Secret-1!' }), {
      id: student.user.id,
      name: 'Omar Said (student)',
      email: `${local}${STUDENT_DOMAIN}`,
      role: 'student',
    });
    assertSession(await sendLogin({ email: `${local}${STAFF_DOMAIN}`, password: 'Advisor-Secret-2!' }), {
      id: staff.user.id,
      name: 'Omar Said (advisor)',
      email: `${local}${STAFF_DOMAIN}`,
      role: 'advisor',
    });

    // Each email with the other account's password
    for (const body of [
      { email: `${local}${STUDENT_DOMAIN}`, password: 'Advisor-Secret-2!' },
      { email: `${local}${STAFF_DOMAIN}`, password: 'Student-Secret-1!' },
    ]) {
      const res = await sendLogin(body);
      assertError(res, 401, WRONG_LOGIN);
      assertNoSession(res);
    }
    assert.equal((await tokenRows({ user: student.user._id })).length, 1);
    assert.equal((await tokenRows({ user: staff.user._id })).length, 1);
  });

  it('accepts only the email as the identifier: not the student id, the full name or another field', SLOW, async () => {
    const { user } = await createActor(ACTORS[0]);
    const { studentId, fullName, gucEmail } = user;

    for (const email of [studentId, fullName, user.id]) {
      const res = await sendLogin({ email, password: PASSWORD });
      assertError(res, 400, NOT_A_GUC_EMAIL);
      assertNoSession(res);
    }
    for (const body of [
      { studentId, password: PASSWORD },
      { gucEmail, password: PASSWORD },
      { username: gucEmail, password: PASSWORD },
      { id: user.id, password: PASSWORD },
    ]) {
      const res = await sendLogin(body);
      assertError(res, 400, '"email" is required');
      assertNoSession(res);
    }
    assert.equal((await tokenRows({ user: user._id })).length, 0);
  });

  it('refuses the right password in another letter case, cut short, or with something added', SLOW, async () => {
    const { user, sessionUser } = await createActor(ADVISOR);
    assert.notEqual(PASSWORD.toLowerCase(), PASSWORD);

    const wrong = [
      PASSWORD.toLowerCase(),
      PASSWORD.toUpperCase(),
      PASSWORD.slice(0, -1),
      PASSWORD.slice(1),
      ` ${PASSWORD}`,
      `${PASSWORD} `,
      `${PASSWORD}${PASSWORD}`,
    ];
    for (const password of wrong) {
      const res = await sendLogin({ email: sessionUser.email, password });
      assertError(res, 401, WRONG_LOGIN);
      assertNoSession(res);
    }
    assert.equal((await tokenRows({ user: user._id })).length, 0);
    assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);
  });

  // bcrypt reads only the first 72 bytes of a password. A longer one can be neither stored nor typed, so
  // no password that differs from the stored one only after that point can ever be accepted.
  it('refuses a password longer than the 72 bytes bcrypt reads, and cannot store one', SLOW, async () => {
    const longest = `Aa1!${'k'.repeat(68)}`;
    assert.equal(Buffer.byteLength(longest), 72);
    const { user, sessionUser } = await createActor(ACTORS[3], { password: longest });
    assertSession(await sendLogin({ email: sessionUser.email, password: longest }), sessionUser);

    // 73 bytes two ways: one more letter, and the same 72 characters with a last letter that takes two bytes
    for (const tooLong of [`${longest}x`, `${longest.slice(0, 71)}\u00e9`]) {
      assert.equal(Buffer.byteLength(tooLong), 73);
      const res = await sendLogin({ email: sessionUser.email, password: tooLong });
      assertError(res, 400, '"password" must be at most 72 bytes long');
      assertNoSession(res);
    }
    // Every byte of a password that fits counts: changing only the last one is a wrong password
    assertError(await sendLogin({ email: sessionUser.email, password: `${longest.slice(0, 71)}x` }), 401, WRONG_LOGIN);
    assert.equal((await tokenRows({ user: user._id })).length, 1, 'a session was created with a refused password');

    // The model refuses it as well, so no account can hold a password that bcrypt would cut short
    await assert.rejects(createActor(ACTORS[3], { password: `${longest}-and-more` }), /at most 72 bytes/);
  });

  it('never locks an account or answers 429, however many wrong passwords came first', SLOW, async () => {
    const { sessionUser } = await createActor(ACTORS[0]);
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      assertError(await sendLogin({ email: sessionUser.email, password: `wrong-guess-${attempt}` }), 401, WRONG_LOGIN);
    }
    assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);
  });
});

describe('POST /api/auth/login: the documented 400 messages, word for word', () => {
  const email = `someone${STAFF_DOMAIN}`;
  const cases = [
    ['an empty object', {}, '"email" is required, "password" is required'],
    ['a missing password', { email }, '"password" is required'],
    ['an empty email', { email: '', password: PASSWORD }, '"email" is not allowed to be empty'],
    ['an empty password', { email, password: '' }, '"password" is not allowed to be empty'],
    ['a numeric email', { email: 12345, password: PASSWORD }, '"email" must be a string'],
    ['a numeric password', { email, password: 12345678 }, '"password" must be a string'],
    ['an email outside the two GUC domains', { email: 'someone@gmail.com', password: PASSWORD }, NOT_A_GUC_EMAIL],
    [
      'a password of 73 bytes',
      { email, password: 'p'.repeat(73) },
      '"password" must be at most 72 bytes long',
    ],
    ['an array instead of an object', [{ email, password: PASSWORD }], '"body" must be of type object'],
    [
      'two problems at once, separated by a comma',
      { email: 'someone@gmail.com', password: 12345678 },
      `${NOT_A_GUC_EMAIL}, "password" must be a string`,
    ],
  ];

  for (const [name, body, message] of cases) {
    it(name, SLOW, async () => {
      const res = await sendLogin(body);
      assertError(res, 400, message);
      assertNoSession(res);
    });
  }

  it('no body, and credentials sent as a form instead of JSON', SLOW, async () => {
    assertError(await api().post(LOGIN), 400, '"body" is required');
    assertError(await api().post(LOGIN).type('form').send({ email, password: PASSWORD }), 400, '"body" is required');
  });

  it('a body that is not valid JSON', SLOW, async () => {
    const res = await api().post(LOGIN).set('Content-Type', 'application/json').send('{"email": ');
    assertError(res, 400, 'Invalid JSON body');
  });

  it('but accepts a password of exactly 72 bytes as input, and then judges it', SLOW, async () => {
    const { sessionUser } = await createActor(ADVISOR);
    assertError(await sendLogin({ email: sessionUser.email, password: 'p'.repeat(72) }), 401, WRONG_LOGIN);
  });
});

describe('the email-domain rule when an account is stored', () => {
  // There is no API that creates an account, so the only place this can be checked is the model
  for (const def of ACTORS) {
    it(`refuses to store ${a(def)} under the other GUC domain or outside GUC`, SLOW, async () => {
      for (const domain of [def.otherDomain, '@gmail.com', `${def.domain}.evil.com`]) {
        const gucEmail = `misplaced.${def.slug}.${(serial += 1)}${domain}`;
        await assert.rejects(
          createUser(def.role, { ...def.fields, gucEmail }),
          (err) => err.name === 'ValidationError' && 'gucEmail' in err.errors,
          `${gucEmail} was stored for a ${def.role}`
        );
        assert.equal(await accountExists(gucEmail), null);
      }
    });

    it(`refuses to move the stored account of ${a(def)} to the other GUC domain when it is saved`, SLOW, async () => {
      const { user, local, sessionUser } = await createActor(def);
      assertTestDb();
      const account = await User.findById(user._id);
      account.gucEmail = `${local}${def.otherDomain}`;

      await assert.rejects(account.save(), (err) => err.name === 'ValidationError' && 'gucEmail' in err.errors);

      assert.equal((await storedUser(user)).gucEmail, sessionUser.email);
      assert.equal(await accountExists(`${local}${def.otherDomain}`), null);
    });
  }
});

describe('there is no sign-up', () => {
  const callers = [{ who: 'a visitor', token: null }];

  // What somebody trying to register would send, under every field name the project uses
  const signUps = [
    {
      fullName: 'Sign Up Student',
      name: 'Sign Up Student',
      gucEmail: `sign.up.student${STUDENT_DOMAIN}`,
      email: `sign.up.student${STUDENT_DOMAIN}`,
      password: PASSWORD,
      newPassword: PASSWORD,
      confirmPassword: PASSWORD,
      role: 'student',
      studentId: '61-90001',
      studentType: 'normal',
      major: 'CSEN',
      currentSemester: 1,
      academicStanding: 'good_standing',
      isActive: true,
    },
    {
      fullName: 'Sign Up Staff',
      name: 'Sign Up Staff',
      gucEmail: `sign.up.staff${STAFF_DOMAIN}`,
      email: `sign.up.staff${STAFF_DOMAIN}`,
      password: PASSWORD,
      newPassword: PASSWORD,
      confirmPassword: PASSWORD,
      role: 'administrator',
      isActive: true,
    },
  ];

  before(async () => {
    for (const def of ACTORS) {
      const { user } = await createActor(def);
      callers.push({ who: a(def), token: (await login(user)).accessToken });
    }
  }, VERY_SLOW);

  // The email goes in the query string as well, because some routes read it from there
  const send = (method, url, token, body) => {
    let req = api()[method](url).query({ email: body.email, gucEmail: body.gucEmail });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return method === 'get' ? req : req.send(body);
  };

  it('answers 404 on the usual sign-up addresses, to a visitor and to every actor', VERY_SLOW, async () => {
    const before = await accountsSnapshot();
    const addresses = [
      '/api/auth/signup',
      '/api/auth/sign-up',
      '/api/auth/register',
      '/api/auth/registration',
      '/api/auth/users',
      '/api/signup',
      '/api/register',
      '/api/accounts',
      '/api/users',
      '/api/users/signup',
      '/api/users/register',
      '/api/students',
      '/api/students/register',
      '/api/advisors/register',
      '/signup',
      '/register',
    ];

    for (const address of addresses) {
      for (const method of ['post', 'put']) {
        for (const { who, token } of callers) {
          const res = await send(method, address, token, signUps[0]);
          assert.equal(res.status, 404, `${method.toUpperCase()} ${address} answered ${res.status} to ${who}: ${res.text}`);
          assertError(res, 404, 'Not Found');
        }
      }
    }
    assert.deepEqual(await accountsSnapshot(), before);
  });

  it('has no route on any module that creates an account or changes a credential', VERY_SLOW, async (t) => {
    const routes = registeredRoutes();
    const listed = routes.map(({ method, path }) => `${method.toUpperCase()} ${path}`);
    // If these are missing, the list of routes was not read properly and the sweep proves nothing
    for (const known of ['POST /api/auth/login', 'GET /api/auth/me', 'PATCH /api/users/:id/status']) {
      assert.ok(listed.includes(known), `${known} is missing from the routes found: ${listed.join(', ')}`);
    }
    const before = await accountsSnapshot();
    const openToVisitors = [];
    const serverErrors = [];

    for (const { method, path } of routes) {
      const name = `${method.toUpperCase()} ${path}`;
      let reached = false;
      for (const { who, token } of callers) {
        for (const signUp of signUps) {
          // A new id for every :param, so a route that creates what it cannot find would show up too
          const url = path.replace(/:\w+/g, () => new mongoose.Types.ObjectId().toString());
          assert.doesNotMatch(url, /[:*{}()]/, `cannot build a URL for ${name}`);

          const res = await send(method, url, token, signUp);

          // The catch-all 404 would mean the URL above never reached the route
          if (!(res.status === 404 && res.body?.message === 'Not Found')) reached = true;
          if (!token && res.status !== 401 && !openToVisitors.includes(name)) openToVisitors.push(name);
          if (res.status >= 500) serverErrors.push(`${name} answered ${res.status} to ${who}`);
        }
      }
      assert.ok(reached, `no request reached ${name}`);
    }

    assert.deepEqual(await accountsSnapshot(), before, 'a route created an account or changed a stored account');
    for (const { email } of signUps) {
      assert.equal(await accountExists(email), null, `${email} now has an account`);
      const res = await sendLogin({ email, password: PASSWORD });
      assertError(res, 401, WRONG_LOGIN);
      assertNoSession(res);
    }

    t.diagnostic(`${routes.length} routes called by ${callers.length} callers with ${signUps.length} sign-up bodies`);
    t.diagnostic(`routes that do not answer 401 to a visitor: ${openToVisitors.join(', ') || 'none'}`);
    t.diagnostic(`5xx answers during the sweep: ${[...new Set(serverErrors)].join('; ') || 'none'}`);
  });

  it('does not create the account when somebody logs in with an unknown GUC email', SLOW, async () => {
    const before = await accountsSnapshot();

    for (const email of [`first.visit${STUDENT_DOMAIN}`, `first.visit${STAFF_DOMAIN}`]) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const res = await sendLogin({ email, password: PASSWORD });
        assertError(res, 401, WRONG_LOGIN);
        assertNoSession(res);
      }
      assert.equal(await accountExists(email), null);
    }
    assert.deepEqual(await accountsSnapshot(), before);
  });

  it('leaves the stored account exactly as it was after logins, /me and /refresh', SLOW, async () => {
    for (const def of [ACTORS[1], ACTORS[4]]) {
      const { user, sessionUser } = await createActor(def);
      const before = JSON.parse(JSON.stringify(await storedUser(user)));

      assertError(await sendLogin({ email: sessionUser.email, password: 'not-the-password' }), 401, WRONG_LOGIN);
      const session = assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);
      assert.equal((await me(session.accessToken)).status, 200);
      assertSession(await refreshWith(session.refreshToken), sessionUser);

      assert.deepEqual(JSON.parse(JSON.stringify(await storedUser(user))), before);
    }
  });
});

describe('only active accounts may log in', () => {
  for (const def of ACTORS) {
    it(`refuses ${a(def)} whose account is not active`, SLOW, async () => {
      const { user, sessionUser } = await createActor(def, { isActive: false });

      const res = await sendLogin({ email: sessionUser.email, password: PASSWORD });

      assertError(res, 403, DEACTIVATED);
      assertNoSession(res);
      // A wrong password is answered like any other wrong login, so only the owner learns the reason
      assertError(await sendLogin({ email: sessionUser.email, password: 'not-the-password' }), 401, WRONG_LOGIN);
      assert.equal((await tokenRows({ user: user._id })).length, 0, 'a session was created for an inactive account');
    });

    it(`refuses ${a(def)} deactivated by an administrator between two logins, until reactivated`, SLOW, async () => {
      const { user, sessionUser } = await createActor(def);
      const first = assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);

      await setActive(user, false);

      const refused = await sendLogin({ email: sessionUser.email, password: PASSWORD });
      assertError(refused, 403, DEACTIVATED);
      assertNoSession(refused);
      // What the first login handed out stops working too
      assertError(await me(first.accessToken), 401, 'Not authenticated');
      const refresh = await refreshWith(first.refreshToken);
      assertError(refresh, 403, DEACTIVATED);
      assertNoSession(refresh);
      assert.equal((await tokenRows({ user: user._id })).length, 1, 'a token was issued to a deactivated account');

      await setActive(user, true);

      const back = assertSession(await sendLogin({ email: sessionUser.email, password: PASSWORD }), sessionUser);
      const mine = await me(back.accessToken);
      assert.equal(mine.status, 200, mine.text);
      assert.deepEqual(mine.body, { user: sessionUser });
    });
  }
});

// The requirement does not settle these. Each test asserts only what cannot reasonably be otherwise
// and reports what the API does today.
describe('observed, not required', () => {
  it('an account already stored under the wrong domain for its role: role and identity are not taken from the email', SLOW, async (t) => {
    for (const def of ACTORS) {
      const { user, local, sessionUser } = await createActor(def);
      const email = `${local}.moved${def.otherDomain}`;
      // An update query skips the model's check, the way a careless import or script would
      await updateUser(user, { gucEmail: email });
      assert.equal((await storedUser(user)).gucEmail, email);

      const res = await sendLogin({ email, password: PASSWORD });

      assert.ok(res.status < 500, `login answered ${res.status}: ${res.text}`);
      let outcome = `refused with ${res.status} ${JSON.stringify(res.body)}`;
      if (res.status === 200) {
        const session = assertSession(res, { ...sessionUser, email });
        assert.deepEqual((await me(session.accessToken)).body, { user: { ...sessionUser, email } });
        outcome = `logged in, with role "${res.body.user.role}"`;
      } else {
        assertError(res, res.status);
        assertNoSession(res);
      }
      const deactivation = await api()
        .patch(`/api/users/${user.id}/status`)
        .set('Authorization', `Bearer ${registrarToken}`)
        .send({ isActive: false });
      t.diagnostic(
        `${def.actor} stored as ${email}: ${outcome}; an administrator's deactivation of it answered ` +
          `${deactivation.status} ${JSON.stringify(deactivation.body)}`
      );
    }
  });

  it('an active advisor, in the advising system or removed from it', SLOW, async (t) => {
    const statuses = {};
    for (const inAdvisingSystem of [true, false]) {
      const { user, sessionUser } = await createActor(ADVISOR, { inAdvisingSystem });
      assert.equal((await storedUser(user)).inAdvisingSystem, inAdvisingSystem);

      const res = await sendLogin({ email: sessionUser.email, password: PASSWORD });

      assert.ok(res.status < 500, `login answered ${res.status}: ${res.text}`);
      if (res.status === 200) assertSession(res, sessionUser);
      else assertError(res, res.status);
      statuses[inAdvisingSystem] = res.status;
    }
    t.diagnostic(
      `login of an active advisor answered ${statuses.true} with inAdvisingSystem true and ${statuses.false} with it false`
    );
  });

  it('an account stored without a password is never logged in', SLOW, async (t) => {
    const { user, sessionUser } = await createActor(ADVISOR);
    await updateUser(user, { $unset: { password: 1 } });
    assert.equal((await storedUser(user)).password, undefined);

    const res = await sendLogin({ email: sessionUser.email, password: PASSWORD });

    assert.notEqual(res.status, 200, 'an account with no password was logged in');
    assertError(res, res.status);
    assertNoSession(res);
    assert.equal((await tokenRows({ user: user._id })).length, 0);
    t.diagnostic(`login for an account stored without a password answered ${res.status} ${JSON.stringify(res.body)}`);
  });

  it('an account whose password was stored without hashing', SLOW, async (t) => {
    const { user, sessionUser } = await createActor(ADVISOR);
    await updateUser(user, { password: 'Plain-Text-Secret-1!' });
    assert.equal((await storedUser(user)).password, 'Plain-Text-Secret-1!');

    const typed = await sendLogin({ email: sessionUser.email, password: 'Plain-Text-Secret-1!' });
    const old = await sendLogin({ email: sessionUser.email, password: PASSWORD });

    for (const res of [typed, old]) {
      assert.ok(res.status < 500, `login answered ${res.status}: ${res.text}`);
      if (res.status !== 200) assertError(res, res.status);
    }
    t.diagnostic(
      `stored plain-text password: typing it answered ${typed.status} ${JSON.stringify(typed.body.message ?? 'a session')}; ` +
        `the password from before answered ${old.status}`
    );
  });

  it('a login body larger than 100 kB is refused', SLOW, async (t) => {
    const { user, sessionUser } = await createActor(ADVISOR);

    const res = await sendLogin({ email: sessionUser.email, password: PASSWORD, padding: 'x'.repeat(150_000) });

    assert.notEqual(res.status, 200);
    assertError(res, res.status);
    assertNoSession(res);
    assert.equal((await tokenRows({ user: user._id })).length, 0);
    t.diagnostic(`a 150 kB login body answered ${res.status} ${JSON.stringify(res.body)}`);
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
