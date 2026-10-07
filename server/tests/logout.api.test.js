// API tests for requirement 3, "log out from the system": each of the five actors logging out through
// POST /api/auth/logout, and what is left of the session afterwards. Run against Timeplex_test.
// tests/auth.api.test.js already tests the endpoint itself: 204 with no content, the removed cookie, a
// missing or garbage cookie, calling it twice, a token that was already rotated, an ignored body, and a
// second session of the same user. Nothing here repeats those.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import RefreshToken from '../src/modules/auth/refreshToken.model.js';
import {
  TEST_DB_NAME,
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
  cookieExpiry,
  createUser,
  login,
  logoutWith,
  me,
  refreshCookie,
  refreshWith,
  sha256,
  signAccess,
  storedUser,
  tokenRow,
  tokenRows,
  updateUser,
  withRefresh,
} from './helpers/authFixtures.js';
import { mockResend, outbox } from './helpers/emailFixtures.js';

// Generous: against Atlas every request crosses the network and bcrypt runs at cost 10
const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };

const LOGIN = '/api/auth/login';
const LOGOUT = '/api/auth/logout';

// The sheet names five actors; the database has four roles, and a student's type tells the first two apart
const ACTORS = [
  { name: 'Normal Student', role: 'student', overrides: { studentType: 'normal' } },
  { name: 'Advising Student', role: 'student', overrides: { studentType: 'advising' } },
  { name: 'Advisor', role: 'advisor' },
  { name: 'Coordinator', role: 'coordinator' },
  { name: 'Administrator', role: 'administrator' },
];

// What login, refresh and /me show of an account
const publicUser = (user) => ({ id: user.id, name: user.fullName, email: user.gucEmail, role: user.role });

// Database rows as plain JSON, so two snapshots compare by value and a difference prints readably
const plain = (value) => JSON.parse(JSON.stringify(value));

// Accounts that no test changes. The write requests below name them, so a request from a logged-out
// session that got through would show up as a change to one of them.
const bystanders = {};
let bystandersAtStart;
const storedBystanders = async () => plain(await Promise.all(Object.values(bystanders).map(storedUser)));

// Every route behind the auth middleware today, written out from src/routes.js and each module's route
// file. Apart from the notification, which does not exist, each write is chosen so that it would change
// a bystander if it were let through.
const protectedRoutes = () => [
  ['get', '/api/auth/me'],
  ['get', '/api/users/me/profile'],
  ['patch', `/api/users/${bystanders.student.id}/status`, { isActive: false }],
  ['get', '/api/notifications'],
  ['patch', `/api/notifications/${new mongoose.Types.ObjectId()}/read`],
  ['get', '/api/wallets/me'],
  ['get', '/api/students'],
  ['get', '/api/students/filter-options'],
  ['get', `/api/students/${bystanders.student.id}`],
  ['get', `/api/advisors/lookup?email=${encodeURIComponent(bystanders.advisorOutside.gucEmail)}`],
  ['get', '/api/advisors/mine'],
  ['post', '/api/advisors', { gucEmail: bystanders.advisorOutside.gucEmail }],
  ['delete', `/api/advisors?email=${encodeURIComponent(bystanders.advisorInside.gucEmail)}`],
  ['put', `/api/advisors/students/${bystanders.advisee.id}`, { advisorId: bystanders.advisorInside.id }],
];

function send([method, path, body], accessToken) {
  const req = api()[method](path).set('Authorization', `Bearer ${accessToken}`);
  return body === undefined ? req : req.send(body);
}

// What the contract promises of every logout: 204, no content, and a Set-Cookie that removes the cookie
function assertLoggedOutResponse(res) {
  assert.equal(res.status, 204, `expected 204 but got ${res.status}: ${res.text}`);
  assert.equal(res.text, '');
  const cookie = refreshCookie(res);
  assert.ok(cookie, 'no Set-Cookie header removes the refresh cookie');
  assert.equal(cookie.value, '');
  assert.ok(cookieExpiry(cookie) <= Date.now(), 'the removed cookie does not expire in the past');
  assert.equal(cookie.attributes.path, '/api/auth');
}

// The access token of an ended session is refused by every protected route, and no request did anything
async function assertRefusedEverywhere(accessToken) {
  for (const route of protectedRoutes()) {
    const [method, path] = route;
    const res = await send(route, accessToken);
    assert.equal(res.status, 401, `${method.toUpperCase()} ${path} answered ${res.status}: ${res.text}`);
    assertError(res, 401, 'Not authenticated');
  }
  assert.deepEqual(await storedBystanders(), bystandersAtStart, 'a refused request changed an account');
}

// The refresh token of an ended session cannot be exchanged, and the refusal hands out no new cookie
async function assertRefreshRefused(refreshToken) {
  const res = await refreshWith(refreshToken);
  assertError(res, 401, 'Invalid token');
  assert.equal(res.headers['set-cookie'], undefined, 'a refused refresh set a cookie');
}

// A session that is still open: its access token names its owner and its refresh token can be exchanged
async function assertStillOpen(session, owner) {
  const who = await me(session.accessToken);
  assert.equal(who.status, 200, who.text);
  assert.deepEqual(who.body, { user: publicUser(owner) });
  const refreshed = await refreshWith(session.refreshToken);
  assert.equal(refreshed.status, 200, refreshed.text);
  assert.deepEqual(refreshed.body.user, publicUser(owner));
}

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  bystanders.student = await createUser('student');
  bystanders.advisee = await createUser('student', { studentType: 'advising' });
  bystanders.advisorOutside = await createUser('advisor');
  bystanders.advisorInside = await createUser('advisor', { inAdvisingSystem: true });
  bystandersAtStart = await storedBystanders();
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('POST /api/auth/logout: every actor can log out of the whole system', () => {
  for (const actor of ACTORS) {
    it(`${actor.name} logs out: 204, the cookie is removed and both tokens are refused by every protected route`, SLOW, async () => {
      const user = await createUser(actor.role, actor.overrides);
      const { accessToken, refreshToken } = await login(user);

      // Control: the session is open. Only the routes that read are called, so nothing changes before
      // the logout. A 403 or a 404 still means the token was accepted; only a 401 would mean it was not.
      const whoAmI = await me(accessToken);
      assert.equal(whoAmI.status, 200, whoAmI.text);
      assert.deepEqual(whoAmI.body, { user: publicUser(user) });
      for (const route of protectedRoutes().filter(([method]) => method === 'get')) {
        const res = await send(route, accessToken);
        assert.notEqual(res.status, 401, `GET ${route[1]} refused a logged-in ${actor.name}: ${res.text}`);
      }

      assertLoggedOutResponse(await logoutWith(refreshToken));

      await assertRefusedEverywhere(accessToken);
      await assertRefreshRefused(refreshToken);
      const rows = await tokenRows({ user: user._id });
      assert.equal(rows.length, 1, 'a token was issued after the logout');
      assert.ok(rows[0].revokedAt, 'the session is not marked as ended in the database');
    });
  }
});

describe('POST /api/auth/logout: which sessions end', () => {
  it("ends that session only: the user's other session and another user's session keep working, and their rows are untouched", SLOW, async () => {
    const user = await createUser('student');
    // The same role on purpose, so nothing but the session tells the two accounts apart
    const neighbour = await createUser('student');
    const laptop = await login(user);
    const phone = await login(user);
    const theirs = await login(neighbour);
    const keptRows = async () => plain(await Promise.all([phone, theirs].map((s) => tokenRow(s.refreshToken))));
    const before = await keptRows();

    assertLoggedOutResponse(await logoutWith(laptop.refreshToken));

    assert.ok((await tokenRow(laptop.refreshToken)).revokedAt, 'the session was not ended');
    assert.deepEqual(await keptRows(), before, 'the logout changed the row of another session');
    assertError(await me(laptop.accessToken), 401, 'Not authenticated');
    await assertStillOpen(phone, user);
    await assertStillOpen(theirs, neighbour);
  });

  it('ends every token of the session, including the access and refresh tokens issued by earlier refreshes', SLOW, async () => {
    const user = await createUser('advisor');
    const first = await login(user);
    const accessTokens = [first.accessToken];
    const refreshTokens = [first.refreshToken];
    for (let i = 0; i < 2; i += 1) {
      const res = await refreshWith(refreshTokens.at(-1));
      assert.equal(res.status, 200, res.text);
      accessTokens.push(res.body.accessToken);
      refreshTokens.push(refreshCookie(res).value);
    }
    for (const token of accessTokens) assert.equal((await me(token)).status, 200);

    // The browser holds only the newest cookie
    assertLoggedOutResponse(await logoutWith(refreshTokens.at(-1)));

    for (const token of accessTokens) assertError(await me(token), 401, 'Not authenticated');
    for (const token of refreshTokens) await assertRefreshRefused(token);
    const rows = await tokenRows({ user: user._id });
    assert.equal(rows.length, 3, 'a token was issued after the logout');
    assert.ok(rows.every((row) => row.revokedAt), 'a token of the session was left unrevoked');
  });

  // White box: the refresh is held at the moment it stores its new token, which is how a refresh that
  // the frontend sent just before the user clicked "log out" can finish after the logout
  it('stays ended when a refresh that was already in flight stores its new token after the logout', SLOW, async (t) => {
    const user = await createUser('coordinator');
    const { accessToken, refreshToken } = await login(user);
    const { family } = await tokenRow(refreshToken);

    const create = RefreshToken.create;
    let reachedCreate;
    const atCreate = new Promise((resolve) => { reachedCreate = resolve; });
    let release;
    const released = new Promise((resolve) => { release = resolve; });
    t.mock.method(RefreshToken, 'create', async function heldCreate(...args) {
      reachedCreate();
      await released;
      return create.apply(this, args);
    });
    const refreshing = refreshWith(refreshToken).then((res) => res);
    // The refresh has passed every check and is about to store its token, or it was already rejected
    await Promise.race([atCreate, refreshing]);
    const loggedOut = await logoutWith(refreshToken);
    release();
    const refreshed = await refreshing;
    t.mock.restoreAll();

    assertLoggedOutResponse(loggedOut);
    let outcome = `the refresh was rejected with ${refreshed.status}`;
    if (refreshed.status === 200) {
      const late = refreshCookie(refreshed).value;
      // Reported, not asserted: it shows whether this run really produced the dangerous ordering
      outcome = (await tokenRow(late)).revokedAt
        ? 'the refresh answered 200 and its row was revoked by the logout'
        : 'the refresh answered 200 and its row was stored, unrevoked, after the logout';
      // Checked before the late cookie is tried, so trying that cookie cannot be what ends the session
      assertError(await me(refreshed.body.accessToken), 401, 'Not authenticated');
      await assertRefreshRefused(late);
    } else {
      assertError(refreshed, 401);
    }
    assertError(await me(accessToken), 401, 'Not authenticated');
    await assertRefreshRefused(refreshToken);
    assert.ok((await tokenRows({ family })).every((row) => row.revokedAt), 'a token of the session was left unrevoked');
    t.diagnostic(outcome);
  });
});

describe('POST /api/auth/logout: what it takes to end a session', () => {
  it('needs only the refresh cookie: an expired or a malformed access token does not stop the logout', SLOW, async () => {
    const user = await createUser('student');
    const headers = {
      'an access token of that session that expired an hour ago': (family) =>
        `Bearer ${signAccess(user.id, { sid: family, expiresIn: -3600 })}`,
      'a malformed access token': () => 'Bearer not-a-real-token',
      'the Basic scheme': () => `Basic ${Buffer.from(`${user.gucEmail}:not-the-password`).toString('base64')}`,
    };

    for (const [name, header] of Object.entries(headers)) {
      const { accessToken, refreshToken } = await login(user);
      const { family } = await tokenRow(refreshToken);
      const value = header(family);
      // Control: a route that requires an access token refuses this header
      assertError(await api().get('/api/auth/me').set('Authorization', value), 401);

      const res = await logoutWith(refreshToken).set('Authorization', value);

      assert.equal(res.status, 204, `with ${name} the logout answered ${res.status}: ${res.text}`);
      assertLoggedOutResponse(res);
      assertError(await me(accessToken), 401, 'Not authenticated');
      await assertRefreshRefused(refreshToken);
    }
  });

  it('ends no session without its refresh token: naming another user or their session anywhere in the request changes nothing', SLOW, async () => {
    const caller = await createUser('student');
    const victim = await createUser('student');
    const mine = await login(caller);
    const theirs = await login(victim);
    const { family } = await tokenRow(theirs.refreshToken);
    // Everything a caller could know about the victim's session short of the refresh token itself
    const named = {
      userId: victim.id,
      user: victim.id,
      id: victim.id,
      email: victim.gucEmail,
      family,
      sid: family,
      sessionId: family,
      tokenHash: sha256(theirs.refreshToken),
    };
    const everyRow = async () => plain(await tokenRows({}));
    const before = await everyRow();

    const withoutACookie = [
      api().post(LOGOUT).send(named),
      api().post(LOGOUT).query(named),
      api().post(LOGOUT).set('Cookie', `userId=${victim.id}; family=${family}; sid=${family}`),
      api().post(LOGOUT).set({ 'x-user-id': victim.id, 'x-mock-user-id': victim.id, 'x-session-id': family }),
      // What a leaked database would give: the stored hash and the session id, but never the token
      logoutWith(sha256(theirs.refreshToken)),
      logoutWith(family),
      // cookie-parser turns a "j:" cookie into an object, which must not reach the database as a query
      logoutWith(encodeURIComponent('j:{"$ne":null}')),
      logoutWith(encodeURIComponent(`j:${JSON.stringify({ family })}`)),
    ];
    for (const request of withoutACookie) assertLoggedOutResponse(await request);
    for (const id of [victim.id, family]) assertError(await api().post(`${LOGOUT}/${id}`), 404, 'Not Found');
    assert.deepEqual(await everyRow(), before, 'a session was ended without its refresh token');

    // The caller's own logout, still naming the victim everywhere it can
    assertLoggedOutResponse(await logoutWith(mine.refreshToken).query(named).send(named));

    assert.ok((await tokenRow(mine.refreshToken)).revokedAt, "the caller's own session was not ended");
    assertError(await me(mine.accessToken), 401, 'Not authenticated');
    await assertStillOpen(theirs, victim);
  });

  it('still ends the session of an account that was deactivated meanwhile, so reactivating the account does not bring it back', SLOW, async () => {
    const user = await createUser('advisor');
    const { accessToken, refreshToken } = await login(user);
    await updateUser(user, { isActive: false });

    assertLoggedOutResponse(await logoutWith(refreshToken));

    assert.ok((await tokenRow(refreshToken)).revokedAt, 'the session is not marked as ended in the database');
    await updateUser(user, { isActive: true });
    assertError(await me(accessToken), 401, 'Not authenticated');
    await assertRefreshRefused(refreshToken);
    // The account itself is fine again: a new login opens a new session
    await assertStillOpen(await login(user), user);
  });
});

describe('POST /api/auth/logout: after logging out', () => {
  it('stops an administrator from changing an account, although the same request worked a moment before', SLOW, async () => {
    const admin = await createUser('administrator');
    const first = await createUser('student');
    const second = await createUser('student');
    const { accessToken, refreshToken } = await login(admin);
    const setStatus = (target, isActive) =>
      api().patch(`/api/users/${target.id}/status`).set('Authorization', `Bearer ${accessToken}`).send({ isActive });
    const isActive = async (user) => (await storedUser(user)).isActive;

    // Control: this token changes an account while its session is open
    const allowed = await setStatus(first, false);
    assert.equal(allowed.status, 200, allowed.text);
    assert.equal(await isActive(first), false);

    assertLoggedOutResponse(await logoutWith(refreshToken));

    assertError(await setStatus(second, false), 401, 'Not authenticated');
    assertError(await setStatus(first, true), 401, 'Not authenticated');
    assert.equal(await isActive(second), true, 'a logged-out administrator deactivated an account');
    assert.equal(await isActive(first), false, 'a logged-out administrator reactivated an account');
  });

  it('lets the user log in again: the new session works, and the old tokens neither come back nor get in its way', SLOW, async () => {
    const user = await createUser('coordinator');
    const old = await login(user);
    assertLoggedOutResponse(await logoutWith(old.refreshToken));

    // A logged-out user is an anonymous visitor: the public routes still answer, even to the stale token
    const health = await api().get('/api/health').set('Authorization', `Bearer ${old.accessToken}`);
    assert.equal(health.status, 200, health.text);
    assert.deepEqual(health.body, { ok: true });
    // A frontend that has not dropped the old token and cookie yet can still log in
    const again = await api()
      .post(LOGIN)
      .set('Authorization', `Bearer ${old.accessToken}`)
      .set('Cookie', withRefresh(old.refreshToken))
      .send({ email: user.gucEmail, password: PASSWORD });
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(again.body.user, publicUser(user));
    const fresh = { accessToken: again.body.accessToken, refreshToken: refreshCookie(again).value };
    const oldSession = (await tokenRow(old.refreshToken)).family;
    const newSession = (await tokenRow(fresh.refreshToken)).family;
    assert.notEqual(newSession, oldSession, 'the new login reused the ended session');

    // The new login did not revive the old session, and replaying its cookie does not end the new one
    assertError(await me(old.accessToken), 401, 'Not authenticated');
    await assertRefreshRefused(old.refreshToken);
    assertLoggedOutResponse(await logoutWith(old.refreshToken));
    await assertStillOpen(fresh, user);
  });
});

// Sections 1.2 and 2.1 of DOCUMENTATION.md do not settle these. Each test asserts only what they do
// promise and reports the rest, so the report shows what the API does today.
describe('POST /api/auth/logout: cases the contract does not spell out', () => {
  it('answers 204 to a valid access token sent without the refresh cookie (whether that session ends is reported, not asserted)', SLOW, async (t) => {
    const user = await createUser('student');
    const { accessToken, refreshToken } = await login(user);

    const res = await api().post(LOGOUT).set('Authorization', `Bearer ${accessToken}`);

    assertLoggedOutResponse(res);
    const access = (await me(accessToken)).status;
    const refresh = (await refreshWith(refreshToken)).status;
    t.diagnostic(
      `after a logout that carried only the access token, GET /api/auth/me answers ${access} and POST /api/auth/refresh answers ${refresh}`
    );
  });

  it("ends the session of the cookie when the access token sent with it is another user's (what happens to that user's session is reported, not asserted)", SLOW, async (t) => {
    const caller = await createUser('student');
    const owner = await createUser('student');
    const mine = await login(caller);
    const theirs = await login(owner);

    const res = await logoutWith(theirs.refreshToken).set('Authorization', `Bearer ${mine.accessToken}`);

    // The cookie is what names the session, so that session is the one that ends
    assertLoggedOutResponse(res);
    assertError(await me(theirs.accessToken), 401, 'Not authenticated');
    await assertRefreshRefused(theirs.refreshToken);
    const access = (await me(mine.accessToken)).status;
    const refresh = (await refreshWith(mine.refreshToken)).status;
    t.diagnostic(
      `for the session of the access token, GET /api/auth/me answers ${access} and POST /api/auth/refresh answers ${refresh}`
    );
  });

  // Section 2.1 says logout always answers 204; section 1.2 says any endpoint answers 400 to a body
  // that is not valid JSON
  it('answers 204 or the general 400 to a body that is not valid JSON (which one, and whether the session ends, is reported, not asserted)', SLOW, async (t) => {
    const user = await createUser('advisor');

    for (const body of ['{', 'null']) {
      const { accessToken, refreshToken } = await login(user);

      const res = await logoutWith(refreshToken).set('Content-Type', 'application/json').send(body);

      if (res.status === 204) assertLoggedOutResponse(res);
      else assertError(res, 400, 'Invalid JSON body');
      const cookie = refreshCookie(res) ? 'removed' : 'left in place';
      const session = (await me(accessToken)).status === 200 ? 'still open' : 'ended';
      t.diagnostic(`a logout with the body ${body} answers ${res.status}; the cookie is ${cookie} and the session is ${session}`);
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
