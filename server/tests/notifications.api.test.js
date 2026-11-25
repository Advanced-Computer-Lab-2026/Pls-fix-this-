// API tests for requirement 5, "view my in-app notifications and mark them as read":
// GET /api/notifications and PATCH /api/notifications/:id/read, run against Timeplex_test.
// Nothing in the application creates a notification yet, so every notification here is inserted
// through the model. Expected bodies are written out from what each test stored, never read back
// from the app.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Notification } from '../src/modules/notifications/notifications.model.js';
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

const NOTIFICATIONS = '/api/notifications';
const readPath = (id) => `${NOTIFICATIONS}/${encodeURIComponent(id)}/read`;

// The five actors of the requirement. The database has four roles: the two kinds of student
// differ only in studentType.
const ACTORS = [
  ['a normal student', 'student', { studentType: 'normal' }],
  ['an advising student', 'student', { studentType: 'advising' }],
  ['an advisor', 'advisor', {}],
  ['a coordinator', 'coordinator', {}],
  ['an administrator', 'administrator', {}],
];
const ROLES = ['student', 'advisor', 'coordinator', 'administrator'];

// The three messages the contract allows when there is no valid access token
const UNAUTHENTICATED = /^(Not authenticated|Invalid token|Token expired)$/;

// No document describes the keys of a notification. The requirement needs five things of one: an
// id to mark it with, its title, its message, whether it is read, and when it was created. Those
// five are compared in full by every test. The response also carries the keys below today; they
// are allowed, and any key that is in neither list fails the test that sees it. The id is accepted
// under "id" or "_id" here, so that its casing fails the two tests written for it (see "the
// response body") and not every test in the file.
const OTHER_KNOWN_KEYS = ['_id', 'user', 'updatedAt', '__v', 'type'];
const KNOWN_KEYS = ['id', 'title', 'message', 'read', 'createdAt', ...OTHER_KNOWN_KEYS];

// Rows are stamped a minute apart in the order they are added, unless a test passes its own time
let tick = Date.now() - 30 * 24 * 60 * 60 * 1000;
const nextTime = () => new Date((tick += 60_000));

let sequence = 0;

// Stores one notification for the owner and returns what the test knows about it. A notification
// stored without a read flag is expected to be unread.
async function notify(owner, fields = {}) {
  assertTestDb();
  sequence += 1;
  const row = {
    title: `Title #${sequence}#`,
    message: `Message #${sequence}#`,
    createdAt: nextTime(),
    ...fields,
  };
  const doc = await Notification.create({ user: owner._id, ...row });
  return { id: doc.id, read: false, ...row };
}

// The whole of what the requirement needs to show of one stored notification
const shown = (row) => ({
  id: row.id,
  title: row.title,
  message: row.message,
  read: row.read,
  createdAt: row.createdAt.toISOString(),
});

// One notification of a response, reduced to those five fields. Fails on a key nobody knows and on
// an owner who is not the caller.
function view(item, caller) {
  assert.equal(item !== null && typeof item === 'object' && !Array.isArray(item), true, 'a notification is not an object');
  const unknown = Object.keys(item).filter((key) => !KNOWN_KEYS.includes(key));
  assert.deepEqual(unknown, [], 'a notification carries keys this test does not know');
  if ('user' in item) assert.equal(item.user, caller.id, 'a notification names another user as its owner');
  return {
    id: item.id ?? item._id,
    title: item.title,
    message: item.message,
    read: item.read,
    createdAt: item.createdAt,
  };
}

function assertOk(res) {
  assert.equal(res.status, 200, `expected 200 but got ${res.status}: ${res.text?.slice(0, 300)}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
}

// The body is { notifications: [...] } and holds exactly these rows, in this order
function assertList(res, caller, rows) {
  assertOk(res);
  assert.deepEqual(Object.keys(res.body), ['notifications']);
  assert.equal(Array.isArray(res.body.notifications), true, 'notifications is not an array');
  assert.deepEqual(
    res.body.notifications.map((item) => view(item, caller)),
    rows.map(shown)
  );
}

// The body is { notification: {...} }: this row, now read
function assertMarked(res, caller, row) {
  assertOk(res);
  assert.deepEqual(Object.keys(res.body), ['notification']);
  assert.deepEqual(view(res.body.notification, caller), { ...shown(row), read: true });
}

// A response that is not a success must not carry anything of a notification
function assertNoNotification(res, ...rows) {
  assert.equal(res.body?.notification, undefined, 'the response carries a notification');
  assert.equal(res.body?.notifications, undefined, 'the response carries a list of notifications');
  for (const row of rows) {
    assert.equal(res.text.includes(row.title), false, `the title of ${row.id} is in the response`);
    assert.equal(res.text.includes(row.message), false, `the message of ${row.id} is in the response`);
  }
}

// Another user's notification may be answered as forbidden or as not found; the sheet does not say which
function assertRefused(res) {
  assert.equal([403, 404].includes(res.status), true, `expected 403 or 404 but got ${res.status}: ${res.text}`);
  assertError(res, res.status);
}

// Stored notifications exactly as stored, as plain JSON (ids as text, dates as ISO text), oldest id first
async function stored(filter = {}) {
  assertTestDb();
  return JSON.parse(JSON.stringify(await Notification.find(filter).sort({ _id: 1 }).lean()));
}

const storedOne = async (row) => (await stored({ _id: row.id }))[0];

// A stored row without the two fields that marking it as read may touch besides the flag itself
const withoutBookkeeping = ({ updatedAt, __v, ...rest }) => rest;

const list = (accessToken) => api().get(NOTIFICATIONS).set('Authorization', `Bearer ${accessToken}`);
const markRead = (accessToken, id) => api().patch(readPath(id)).set('Authorization', `Bearer ${accessToken}`);

// One login per account, reused: the tests that need a session of their own call login() themselves
const tokens = new Map();
async function tokenOf(user) {
  if (!tokens.has(user.id)) tokens.set(user.id, (await login(user)).accessToken);
  return tokens.get(user.id);
}

// Every key of a JSON value at any depth; unlike allKeys in the helpers it does not count array indexes
function keysOf(value) {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)]);
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// One account of each actor with a read and an unread notification. No test changes them; the last
// describe checks that they are exactly as they were stored.
const crowd = [];

before(async () => {
  // Nothing here should send an email; the fake fetch turns any attempt into a recorded, harmless call
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  for (const [name, role, overrides] of ACTORS) {
    const user = await createUser(role, overrides);
    crowd.push({ name, user, rows: [await notify(user, { read: true }), await notify(user)] });
  }
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) {
    console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
    console.log(`Commands sent per database: ${JSON.stringify(result.commands)}`);
  }
}, VERY_SLOW);

describe('GET /api/notifications: every actor views their own notifications', () => {
  for (const [name, role, overrides] of ACTORS) {
    it(`shows ${name} their notifications, newest first, each with its id, title, message, read flag and time`, SLOW, async () => {
      const user = await createUser(role, overrides);
      if (role === 'student') assert.equal(user.studentType, overrides.studentType);
      const oldest = await notify(user, {
        title: 'Schedule published',
        message: 'Your Winter 2026 schedule is ready for review.',
        read: true,
      });
      const middle = await notify(user, { title: 'Request approved', message: `Request ${name} was approved.` });
      const newest = await notify(user);

      const res = await list(await tokenOf(user));

      assertList(res, user, [newest, middle, oldest]);
    });
  }

  it('answers a user who has no notifications with 200 and an empty list', SLOW, async () => {
    for (const [, role, overrides] of ACTORS) {
      const user = await createUser(role, overrides);

      const res = await list(await tokenOf(user));

      assertOk(res);
      assert.deepEqual(res.body, { notifications: [] });
    }
  });

  it('shows a notification stored without a read flag as unread', SLOW, async () => {
    const user = await createUser('student');
    // Only an owner, a title and a message: what a feature that raises a notification would pass
    assertTestDb();
    const doc = await Notification.create({ user: user._id, title: 'Advisor assigned', message: 'You have a new advisor.' });

    const res = await list(await tokenOf(user));

    assertOk(res);
    assert.deepEqual(Object.keys(res.body), ['notifications']);
    assert.equal(res.body.notifications.length, 1);
    const item = view(res.body.notifications[0], user);
    assert.deepEqual(
      { id: item.id, title: item.title, message: item.message, read: item.read },
      { id: doc.id, title: 'Advisor assigned', message: 'You have a new advisor.', read: false }
    );
    // The creation time was set by the database layer, not by the test: it is checked to be a moment ago
    assert.match(item.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const age = Date.now() - Date.parse(item.createdAt);
    assert.equal(age >= -1000 && age < 60_000, true, `createdAt is ${item.createdAt}, ${age} ms ago`);
  });

  it('shows a notification that arrives between two requests on the next request, at the top', SLOW, async () => {
    const user = await createUser('advisor');
    const token = await tokenOf(user);
    const first = await notify(user);
    assertList(await list(token), user, [first]);

    const second = await notify(user);

    assertList(await list(token), user, [second, first]);
  });

  it('returns a title and a message with non-ASCII characters, quotes and markup unchanged', SLOW, async () => {
    const user = await createUser('coordinator');
    const row = await notify(user, {
      title: 'تم تحديث الجدول "Schedule" — <b>O\'Connor</b> & co.',
      message: `Line one\nLine two\t{"read":true} \\ 😀 ${'long '.repeat(400)}`,
    });

    const res = await list(await tokenOf(user));

    assertList(res, user, [row]);
  });
});

describe('GET /api/notifications: the order of the list', () => {
  const hoursAgo = (hours) => new Date(Date.now() - hours * 60 * 60 * 1000);

  it('orders by creation time, newest first, whatever order the notifications were stored in', SLOW, async () => {
    const user = await createUser('student');
    // Stored in an order that is neither oldest first nor newest first
    const third = await notify(user, { createdAt: hoursAgo(30) });
    const first = await notify(user, { createdAt: hoursAgo(1) });
    const fifth = await notify(user, { createdAt: hoursAgo(500) });
    const second = await notify(user, { createdAt: hoursAgo(2), read: true });
    const fourth = await notify(user, { createdAt: hoursAgo(31) });

    const res = await list(await tokenOf(user));

    assertList(res, user, [first, second, third, fourth, fifth]);
  });

  it('keeps that order when notifications are marked as read: reading one does not move it', SLOW, async () => {
    const user = await createUser('advisor');
    const token = await tokenOf(user);
    const oldest = await notify(user, { createdAt: hoursAgo(72) });
    const middle = await notify(user, { createdAt: hoursAgo(48) });
    const newest = await notify(user, { createdAt: hoursAgo(24) });

    assertMarked(await markRead(token, oldest.id), user, oldest);
    assertList(await list(token), user, [newest, middle, { ...oldest, read: true }]);

    assertMarked(await markRead(token, middle.id), user, middle);
    assertList(await list(token), user, [newest, { ...middle, read: true }, { ...oldest, read: true }]);
  });

  it('lists notifications created in the same millisecond between the newer and the older ones (their order among themselves is reported, not asserted)', SLOW, async (t) => {
    const user = await createUser('student');
    const token = await tokenOf(user);
    const older = await notify(user);
    const sameTime = nextTime();
    const tied = [];
    for (let i = 0; i < 4; i += 1) tied.push(await notify(user, { createdAt: sameTime }));
    const newer = await notify(user);
    const byId = (a, b) => a.id.localeCompare(b.id);

    const orders = [];
    for (let request = 0; request < 5; request += 1) {
      const res = await list(token);
      assertOk(res);
      const views = res.body.notifications.map((item) => view(item, user));
      assert.equal(views.length, 6);
      assert.deepEqual(views[0], shown(newer));
      assert.deepEqual(views[5], shown(older));
      assert.deepEqual(views.slice(1, 5).sort(byId), tied.map(shown).sort(byId));
      orders.push(views.slice(1, 5).map((item) => tied.findIndex((row) => row.id === item.id) + 1).join(','));
    }

    t.diagnostic(
      `four notifications with the same createdAt, numbered in the order they were stored, came back as ` +
        `[${orders[0]}]; the order was ${new Set(orders).size === 1 ? 'the same' : `NOT the same (${orders.join(' | ')})`} over five requests`
    );
  });
});

describe('GET /api/notifications: only my own', () => {
  let alice;
  let bob;
  let administrator;
  let coordinator;
  let aliceRows;
  let bobRows;
  let administratorRows;
  let coordinatorRows;

  before(async () => {
    alice = await createUser('student', { fullName: 'Alice Only' });
    bob = await createUser('student', { fullName: 'Bob Other', studentType: 'advising' });
    administrator = await createUser('administrator', { fullName: 'Admin Reader' });
    coordinator = await createUser('coordinator', { fullName: 'Coordinator Reader' });
    const older = { alice: await notify(alice), bob: await notify(bob, { read: true }) };
    aliceRows = [await notify(alice, { read: true }), older.alice];
    bobRows = [await notify(bob), older.bob];
    administratorRows = [await notify(administrator)];
    coordinatorRows = [await notify(coordinator)];
  }, VERY_SLOW);

  it('gives two users each their own list and nothing of the other', SLOW, async () => {
    const a = await list(await tokenOf(alice));
    const b = await list(await tokenOf(bob));

    assertList(a, alice, aliceRows);
    assertList(b, bob, bobRows);
    assertNoNotification({ text: a.text }, ...bobRows);
    assertNoNotification({ text: b.text }, ...aliceRows);
    assert.equal(a.text.includes(bob.id), false, "another user's id is in the response");
  });

  it("gives an administrator and a coordinator their own list, never a student's", SLOW, async () => {
    const staffLists = [
      [administrator, administratorRows],
      [coordinator, coordinatorRows],
    ];
    for (const [user, rows] of staffLists) {
      const token = await tokenOf(user);
      const responses = [
        await list(token),
        await list(token).query({ user: alice.id, userId: alice.id, studentId: alice.studentId }),
        await list(token).send({ user: alice.id, userId: alice.id }),
        await list(token).set('X-User-Id', alice.id),
      ];
      for (const res of responses) {
        assertList(res, user, rows);
        assertNoNotification({ text: res.text }, ...aliceRows, ...bobRows);
      }
    }
  });

  it('ignores a query string that names another user', SLOW, async () => {
    const token = await tokenOf(alice);
    const email = encodeURIComponent(bob.gucEmail);
    const queries = [
      `user=${bob.id}`,
      `userId=${bob.id}`,
      `id=${bob.id}`,
      `_id=${bob.id}`,
      `owner=${bob.id}`,
      `recipient=${bob.id}`,
      `email=${email}`,
      `gucEmail=${email}`,
      `user=${bob.id}&user=${alice.id}`,
      `user=${alice.id}&user=${bob.id}`,
      'user[$ne]=x',
      `user[$in][]=${bob.id}`,
      `id=${bobRows[0].id}`,
      `_id=${bobRows[0].id}`,
      'role=administrator',
    ];

    for (const query of queries) {
      const res = await list(token).query(query);
      assertList(res, alice, aliceRows);
      assertNoNotification({ text: res.text }, ...bobRows);
    }
  });

  it('ignores a request body, headers, cookies and stray tokens that name another user', SLOW, async () => {
    const mine = await login(alice);
    const theirs = await login(bob);
    const responses = [
      await list(mine.accessToken).send({ user: bob.id, userId: bob.id, id: bob.id, email: bob.gucEmail }),
      await list(mine.accessToken).send({ user: { id: bob.id }, filter: { user: bob.id } }),
      await list(mine.accessToken)
        .set('X-User-Id', bob.id)
        .set('X-User', bob.gucEmail)
        .set('X-Auth-User', bob.id)
        .set('X-Role', 'administrator')
        .set('From', bob.gucEmail),
      await list(mine.accessToken).set(
        'Cookie',
        `refreshToken=${theirs.refreshToken}; accessToken=${theirs.accessToken}; token=${theirs.accessToken}`
      ),
      await list(mine.accessToken).query({ access_token: theirs.accessToken, token: theirs.accessToken }),
    ];

    for (const res of responses) {
      assertList(res, alice, aliceRows);
      assertNoNotification({ text: res.text }, ...bobRows);
    }
  });

  it('never shows a notification of another user whatever filter, sort or paging the query asks for (what the query does is reported, not asserted)', SLOW, async (t) => {
    const token = await tokenOf(alice);
    const mine = aliceRows.map(shown);
    const seen = [];

    for (const query of ['read=false', 'read=true', 'unread=true', 'limit=1', 'page=2&limit=1', 'sort=createdAt', 'sort=-read']) {
      const res = await list(token).query(query);
      assertOk(res);
      assert.deepEqual(Object.keys(res.body), ['notifications']);
      const views = res.body.notifications.map((item) => view(item, alice));
      for (const item of views) assert.deepEqual(item, mine.find((row) => row.id === item.id), `?${query} showed a foreign notification`);
      assertNoNotification({ text: res.text }, ...bobRows);
      const same = JSON.stringify(views) === JSON.stringify(mine);
      seen.push(`?${query} -> ${same ? 'the whole list, unchanged' : `${views.length} of ${mine.length}`}`);
    }

    t.diagnostic(seen.join('; '));
  });

  it('keeps simultaneous requests apart, for viewing and for marking', VERY_SLOW, async () => {
    const people = [];
    for (const [, role, overrides] of [...ACTORS, ...ACTORS]) {
      const user = await createUser(role, overrides);
      people.push({ user, token: await tokenOf(user), rows: [await notify(user), await notify(user)] });
    }

    for (let round = 1; round <= 3; round += 1) {
      const responses = await Promise.all(people.map(({ token }) => list(token)));
      responses.forEach((res, i) => assertList(res, people[i].user, [people[i].rows[1], people[i].rows[0]]));
    }

    const marked = await Promise.all(people.map(({ token, rows }) => markRead(token, rows[0].id)));
    marked.forEach((res, i) => assertMarked(res, people[i].user, people[i].rows[0]));

    const afterwards = await Promise.all(people.map(({ token }) => list(token)));
    afterwards.forEach((res, i) =>
      assertList(res, people[i].user, [people[i].rows[1], { ...people[i].rows[0], read: true }])
    );
  });
});

describe('GET /api/notifications: viewing changes nothing', () => {
  it('does not mark anything as read, and sends only reads to the database', SLOW, async () => {
    const user = await createUser('student', { studentType: 'advising' });
    const rows = [await notify(user), await notify(user), await notify(user, { read: true })];
    const token = await tokenOf(user);
    const reads = ['find', 'aggregate', 'count', 'distinct', 'getMore'];
    const writes = () =>
      Object.fromEntries(
        Object.entries(commandsByDatabase()[TEST_DB_NAME] ?? {}).filter(([name]) => !reads.includes(name))
      );
    const finds = () => commandsByDatabase()[TEST_DB_NAME]?.find ?? 0;
    const storedBefore = await stored();
    const writesBefore = writes();
    const findsBefore = finds();

    for (let request = 0; request < 3; request += 1) {
      assertList(await list(token), user, [rows[2], rows[1], rows[0]]);
    }

    assert.ok(finds() > findsBefore, 'no read was recorded, so the command log is not working');
    assert.deepEqual(writes(), writesBefore);
    assert.deepEqual(await stored(), storedBefore);
    assert.equal(outbox.length, 0, 'an email was sent');
  });
});

describe('PATCH /api/notifications/:id/read: every actor marks their own notifications as read', () => {
  for (const [name, role, overrides] of ACTORS) {
    it(`lets ${name} mark one notification as read: it answers with that notification, now read, and the list shows it`, SLOW, async () => {
      const user = await createUser(role, overrides);
      const token = await tokenOf(user);
      const first = await notify(user);
      const second = await notify(user);
      const third = await notify(user);
      assertList(await list(token), user, [third, second, first]);

      const res = await markRead(token, second.id);

      assertMarked(res, user, second);
      assertList(await list(token), user, [third, { ...second, read: true }, first]);
      assert.equal((await storedOne(second)).read, true);
      assert.equal((await storedOne(first)).read, false);
      assert.equal((await storedOne(third)).read, false);
    });
  }

  it('changes exactly one stored notification, and of that one only the read flag', SLOW, async () => {
    const user = await createUser('student');
    const other = await createUser('student');
    await notify(user);
    const target = await notify(user);
    await notify(user, { read: true });
    await notify(other);
    const before = await stored();
    const targetBefore = before.find((row) => row._id === target.id);
    assert.deepEqual(
      withoutBookkeeping(targetBefore),
      {
        _id: target.id,
        user: user.id,
        title: target.title,
        message: target.message,
        read: false,
        createdAt: target.createdAt.toISOString(),
      },
      'the notification was not stored the way the test meant it to be'
    );

    const res = await markRead(await tokenOf(user), target.id);

    assertMarked(res, user, target);
    const afterwards = await stored();
    assert.equal(afterwards.length, before.length);
    before.forEach((row, i) => {
      if (row._id === target.id) {
        assert.deepEqual(withoutBookkeeping(afterwards[i]), { ...withoutBookkeeping(row), read: true });
      } else {
        assert.deepEqual(afterwards[i], row, `notification ${row._id} was changed as well`);
      }
    });
  });

  it('is safe to repeat: every further call answers 200 with the same notification, and it stays read', SLOW, async (t) => {
    const user = await createUser('advisor');
    const token = await tokenOf(user);
    const row = await notify(user);
    const untouched = await notify(user);
    const stamps = [(await storedOne(row)).updatedAt];

    for (let call = 1; call <= 4; call += 1) {
      const res = await markRead(token, row.id);
      assertMarked(res, user, row);
      const now = await storedOne(row);
      assert.equal(now.read, true, `call ${call} left it unread`);
      stamps.push(now.updatedAt);
    }

    assertList(await list(token), user, [untouched, { ...row, read: true }]);
    assert.equal((await stored({ user: user.id })).length, 2);
    t.diagnostic(
      `stored updatedAt: the first call ${stamps[1] === stamps[0] ? 'left it as it was' : 'set it to the time of the call'}; ` +
        `calls 2 to 4 ${new Set(stamps.slice(1)).size === 1 ? 'did not change it again' : 'changed it again'}`
    );
  });

  it('answers 200 for a notification that was already read when it was stored', SLOW, async () => {
    const user = await createUser('coordinator');
    const row = await notify(user, { read: true });
    const before = await storedOne(row);

    const res = await markRead(await tokenOf(user), row.id);

    assertMarked(res, user, row);
    assert.deepEqual(withoutBookkeeping(await storedOne(row)), withoutBookkeeping(before));
  });

  it('answers five simultaneous calls for the same notification with 200', SLOW, async () => {
    const user = await createUser('administrator');
    const token = await tokenOf(user);
    const row = await notify(user);
    const untouched = await notify(user);

    const responses = await Promise.all([1, 2, 3, 4, 5].map(() => markRead(token, row.id)));

    for (const res of responses) assertMarked(res, user, row);
    assertList(await list(token), user, [untouched, { ...row, read: true }]);
  });

  it('survives new requests, a new login and a logout: the read flag belongs to the account, not the session', SLOW, async () => {
    const user = await createUser('student');
    const row = await notify(user);
    const unread = await notify(user);
    const laptop = await login(user);
    assertMarked(await markRead(laptop.accessToken, row.id), user, row);
    const expected = [unread, { ...row, read: true }];

    assertList(await list(laptop.accessToken), user, expected);
    assertList(await list(laptop.accessToken), user, expected);
    const phone = await login(user);
    assertList(await list(phone.accessToken), user, expected);
    assert.equal((await logoutWith(laptop.refreshToken)).status, 204);
    assertList(await list(phone.accessToken), user, expected);
    const later = await login(user);
    assertList(await list(later.accessToken), user, expected);
  });

  it('lets a user mark every one of their notifications, one request each', SLOW, async () => {
    const user = await createUser('student', { studentType: 'advising' });
    const token = await tokenOf(user);
    const rows = [];
    for (let i = 0; i < 6; i += 1) rows.push(await notify(user));
    const newestFirst = [...rows].reverse();

    // Not in list order, so each call has to find its own notification
    for (const row of [rows[3], rows[0], rows[5], rows[1], rows[4], rows[2]]) {
      assertMarked(await markRead(token, row.id), user, row);
    }

    assertList(await list(token), user, newestFirst.map((row) => ({ ...row, read: true })));
    for (const row of await stored({ user: user.id })) assert.equal(row.read, true);
  });

  it('never answers a conditional request for the list with a stale 304 once a notification was marked as read', SLOW, async (t) => {
    const user = await createUser('advisor');
    const token = await tokenOf(user);
    const row = await notify(user);
    const first = await list(token);
    assertList(first, user, [row]);
    const { etag } = first.headers;
    t.diagnostic(`ETag: ${etag ?? '(not set)'}; Cache-Control: ${first.headers['cache-control'] ?? '(not set)'}`);
    if (!etag) return;

    const unchanged = await list(token).set('If-None-Match', etag);
    t.diagnostic(`If-None-Match with the current ETag answers ${unchanged.status}`);
    assert.ok([200, 304].includes(unchanged.status), `an unchanged list answered ${unchanged.status}`);

    assertMarked(await markRead(token, row.id), user, row);
    const afterwards = await list(token).set('If-None-Match', etag);

    assert.equal(afterwards.status, 200, 'the list was answered from the cache although a notification changed');
    assertList(afterwards, user, [{ ...row, read: true }]);
  });
});

describe('PATCH /api/notifications/:id/read: a body cannot change anything else', () => {
  it('ignores a body that tries to change other fields: the notification becomes read and nothing else moves', VERY_SLOW, async () => {
    const user = await createUser('student');
    const other = await createUser('advisor');
    const token = await tokenOf(user);
    const foreign = await notify(other);
    const future = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const bodies = [
      { read: false },
      { read: 'no' },
      { title: 'HACKED', message: 'HACKED' },
      { user: other.id },
      { user: other.id, userId: other.id, owner: other.id },
      { _id: foreign.id, id: foreign.id },
      { createdAt: future, updatedAt: future },
      { $set: { title: 'HACKED' }, $unset: { message: 1 } },
      { notification: { title: 'HACKED', read: false, user: other.id } },
      { read: false, title: 'HACKED', message: 'HACKED', user: other.id, _id: foreign.id, createdAt: future, __v: 99 },
      ['HACKED'],
    ];

    for (const body of bodies) {
      const row = await notify(user);
      const before = await stored();

      const res = await markRead(token, row.id).send(body);

      assert.equal(res.status, 200, `the body ${JSON.stringify(body)} answered ${res.status}: ${res.text}`);
      assertMarked(res, user, row);
      const afterwards = await stored();
      assert.equal(afterwards.length, before.length, `the body ${JSON.stringify(body)} added or removed a notification`);
      before.forEach((old, i) => {
        if (old._id === row.id) {
          assert.deepEqual(
            withoutBookkeeping(afterwards[i]),
            { ...withoutBookkeeping(old), read: true },
            `the body ${JSON.stringify(body)} changed more than the read flag`
          );
        } else {
          assert.deepEqual(afterwards[i], old, `the body ${JSON.stringify(body)} changed notification ${old._id}`);
        }
      });
    }

    assertList(await list(await tokenOf(other)), other, [foreign]);
  });

  it('cannot be used to mark a notification as unread again', SLOW, async () => {
    const user = await createUser('coordinator');
    const token = await tokenOf(user);
    const row = await notify(user);
    assertMarked(await markRead(token, row.id), user, row);

    for (const body of [{ read: false }, { read: 0 }, { read: null }, { unread: true }]) {
      const res = await markRead(token, row.id).send(body);
      assertMarked(res, user, row);
      assert.equal((await storedOne(row)).read, true, `the body ${JSON.stringify(body)} made it unread`);
    }
    const viaQuery = await markRead(token, row.id).query({ read: 'false', value: 'false' });
    assertMarked(viaQuery, user, row);

    assertList(await list(token), user, [{ ...row, read: true }]);
  });

  it('answers 400 { message: "Invalid JSON body" } for a body that is not valid JSON, and marks nothing', SLOW, async () => {
    const user = await createUser('student');
    const row = await notify(user);
    const before = await stored();

    const res = await markRead(await tokenOf(user), row.id).set('Content-Type', 'application/json').send('{"read": ');

    assertError(res, 400, 'Invalid JSON body');
    assertNoNotification(res, row);
    assert.deepEqual(await stored(), before);
  });
});

describe("PATCH /api/notifications/:id/read: another user's notification", () => {
  // One owner per actor, each with one unread notification that must stay unread
  const owners = [];

  before(async () => {
    for (const [name, role, overrides] of ACTORS) {
      const user = await createUser(role, overrides);
      owners.push({ name, user, row: await notify(user) });
    }
  }, VERY_SLOW);

  for (const [name, role, overrides] of ACTORS) {
    it(`refuses ${name} who names a notification of any other user, and leaves it unread`, VERY_SLOW, async () => {
      const caller = await createUser(role, overrides);
      const token = await tokenOf(caller);
      const own = await notify(caller);
      const before = await stored();

      for (const owner of owners) {
        const res = await markRead(token, owner.row.id);
        assert.notEqual(res.status, 200, `${name} marked the notification of ${owner.name}: ${res.text}`);
        assertRefused(res);
        assertNoNotification(res, owner.row);
        assert.equal((await storedOne(owner.row)).read, false);
      }

      assert.deepEqual(await stored(), before);
      // The caller's own notification is not affected by the refusals and can still be marked
      assertList(await list(token), caller, [own]);
      assertMarked(await markRead(token, own.id), caller, own);
      for (const owner of owners) assertList(await list(await tokenOf(owner.user)), owner.user, [owner.row]);
    });
  }

  it('refuses it however the request claims the notification: by query, body or headers', SLOW, async () => {
    const caller = await createUser('administrator');
    const token = await tokenOf(caller);
    const owner = owners[0];
    const before = await stored();
    const claim = { user: caller.id, userId: caller.id, owner: caller.id, role: 'administrator', force: true };

    const responses = [
      await markRead(token, owner.row.id).query(claim),
      await markRead(token, owner.row.id).query({ user: owner.user.id, userId: owner.user.id }),
      await markRead(token, owner.row.id).send(claim),
      await markRead(token, owner.row.id).send({ user: owner.user.id, userId: owner.user.id, read: true }),
      await markRead(token, owner.row.id).set('X-User-Id', owner.user.id).set('X-Role', 'administrator'),
    ];

    for (const res of responses) {
      assertRefused(res);
      assertNoNotification(res, owner.row);
    }
    assert.deepEqual(await stored(), before);
  });

  it('answers with an error for it and for an id that matches nothing (whether the two answers can be told apart is reported, not asserted)', SLOW, async (t) => {
    const caller = await createUser('student');
    const token = await tokenOf(caller);

    const foreign = await markRead(token, owners[2].row.id);
    const missing = await markRead(token, new mongoose.Types.ObjectId().toString());

    assertRefused(foreign);
    assertError(missing, 404);
    t.diagnostic(`another user's notification: ${foreign.status} ${JSON.stringify(foreign.body)}`);
    t.diagnostic(`an id that matches nothing: ${missing.status} ${JSON.stringify(missing.body)}`);
    t.diagnostic(
      foreign.status === missing.status && foreign.text === missing.text
        ? 'the two answers are identical, so the response does not reveal that the notification exists'
        : 'the two answers differ, so the response reveals that the notification exists'
    );
  });
});

describe('PATCH /api/notifications/:id/read: ids that name no notification', () => {
  it('answers 404 { message } for a well-formed id that matches no notification, and changes nothing', SLOW, async (t) => {
    const user = await createUser('student');
    const token = await tokenOf(user);
    const row = await notify(user);
    const removed = await notify(user);
    assertTestDb();
    await Notification.deleteOne({ _id: removed.id });
    const lastDigit = row.id.at(-1) === '0' ? '1' : '0';
    const ids = {
      'a new id': new mongoose.Types.ObjectId().toString(),
      "the caller's own user id": user.id,
      'the id of a notification that was removed': removed.id,
      "the id of the caller's notification with its last digit changed": row.id.slice(0, -1) + lastDigit,
      'twenty-four zeros': '0'.repeat(24),
    };
    const before = await stored();

    for (const [name, id] of Object.entries(ids)) {
      const res = await markRead(token, id);
      assert.equal(res.status, 404, `${name} answered ${res.status}: ${res.text}`);
      assertError(res, 404);
      assertNoNotification(res, row, removed);
      t.diagnostic(`${name}: 404 ${JSON.stringify(res.body)}`);
    }

    assert.deepEqual(await stored(), before);
    assertList(await list(token), user, [row]);
  });

  it('answers 400 { message: "Invalid <field>: <value>" } for an id that is not a valid database id, and changes nothing', VERY_SLOW, async (t) => {
    const user = await createUser('advisor');
    const token = await tokenOf(user);
    const row = await notify(user);
    const invalid = [
      'abc',
      '123',
      '0',
      'me',
      'all',
      'undefined',
      'null',
      'abcdefghijkl',
      '0123456789abcdef0123456',
      '0123456789abcdef012345678',
      'zzzzzzzzzzzzzzzzzzzzzzzz',
      '{"$ne":null}',
      '[object Object]',
      `${row.id}x`,
      row.id.slice(0, -1),
      ` ${row.id}`,
      `${row.id},${row.id}`,
    ];
    const before = await stored();

    for (const id of invalid) {
      const res = await markRead(token, id);
      assert.equal(res.status, 400, `the id ${JSON.stringify(id)} answered ${res.status}: ${res.text}`);
      assertError(res, 400, new RegExp(`^Invalid \\S+: ${escapeRegExp(id)}$`));
      assertNoNotification(res, row);
    }
    t.diagnostic(`the id "abc" answers 400 ${JSON.stringify((await markRead(token, 'abc')).body)}`);

    assert.deepEqual(await stored(), before);
    assertList(await list(token), user, [row]);
  });
});

describe('authentication, on both endpoints', () => {
  let student;
  let session;
  let row;
  const valid = (options) => signAccess(student.id, { sid: session, ...options });

  before(async () => {
    student = await createUser('student', { fullName: 'Guarded Student' });
    // A hand-signed token is only accepted if it belongs to a live session
    session = await startSession(student);
    row = await notify(student);
  }, SLOW);

  it('accepts a hand-signed token (the control for the rejections below)', SLOW, async () => {
    const control = await notify(student, { createdAt: new Date(row.createdAt.getTime() - 60_000) });

    assertList(await list(valid()), student, [row, control]);
    assertMarked(await markRead(valid(), control.id), student, control);
    assertList(await list(valid()), student, [row, { ...control, read: true }]);
  });

  describe('answers 401 { message }, shows nothing and marks nothing for', () => {
    // Headers are built when the test runs, once the account and its session exist
    const rejected = [
      ['no Authorization header', () => null],
      ['an empty Authorization header', () => ''],
      ['the Bearer scheme with no token', () => 'Bearer'],
      ['a garbage token', () => 'Bearer not-a-real-token'],
      ['a garbage token shaped like a JWT', () => 'Bearer aaaa.bbbb.cccc'],
      ['a valid token sent under the Basic scheme', () => `Basic ${valid()}`],
      ['a valid token sent with no scheme', () => valid()],
      ['a token signed with a different secret', () => `Bearer ${valid({ secret: 'a-different-secret' })}`],
      ['a token signed with the refresh secret', () => `Bearer ${valid({ secret: process.env.JWT_REFRESH_SECRET })}`],
      ['a valid token with its signature cut off', () => `Bearer ${valid().split('.').slice(0, 2).join('.')}.`],
      ['a token that expired 90 seconds ago', () => `Bearer ${valid({ expiresIn: -90 })}`],
      ['a token that names no session', () => `Bearer ${signAccess(student.id)}`],
      [
        'a token for an account that does not exist',
        () => `Bearer ${signAccess(new mongoose.Types.ObjectId(), { sid: session })}`,
      ],
    ];

    for (const [name, header] of rejected) {
      it(name, SLOW, async () => {
        const value = header();
        const send = (req) => (value === null ? req : req.set('Authorization', value));

        const listed = await send(api().get(NOTIFICATIONS));
        const marked = await send(api().patch(readPath(row.id)));

        for (const res of [listed, marked]) {
          assertError(res, 401, UNAUTHENTICATED);
          assertNoNotification(res, row);
        }
        assert.equal((await storedOne(row)).read, false);
      });
    }

    it('a valid token sent anywhere but the Authorization header', SLOW, async () => {
      const token = valid();
      const responses = [
        await api().get(NOTIFICATIONS).query({ access_token: token, token }),
        await api().get(NOTIFICATIONS).set('Cookie', `accessToken=${token}; token=${token}`),
        await api().get(NOTIFICATIONS).send({ accessToken: token, token }),
        await api().patch(readPath(row.id)).query({ access_token: token, token }),
        await api().patch(readPath(row.id)).set('Cookie', `accessToken=${token}; token=${token}`),
        await api().patch(readPath(row.id)).send({ accessToken: token, token }),
      ];

      for (const res of responses) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoNotification(res, row);
      }
      assert.equal((await storedOne(row)).read, false);
    });

    it('a refresh token presented as the access token, or sent as the cookie alone', SLOW, async () => {
      const user = await createUser('advisor');
      const mine = await notify(user);
      const { refreshToken } = await login(user);
      const responses = [
        await list(refreshToken),
        await api().get(NOTIFICATIONS).set('Cookie', `refreshToken=${refreshToken}`),
        await markRead(refreshToken, mine.id),
        await api().patch(readPath(mine.id)).set('Cookie', `refreshToken=${refreshToken}`),
      ];

      for (const res of responses) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoNotification(res, mine);
      }
      assert.equal((await storedOne(mine)).read, false);
    });
  });

  it('rejects the token on the very next request after logout, for viewing and for marking', SLOW, async () => {
    const user = await createUser('coordinator');
    const mine = await notify(user);
    const { accessToken, refreshToken } = await login(user);
    assertList(await list(accessToken), user, [mine]);

    assert.equal((await logoutWith(refreshToken)).status, 204);
    const listed = await list(accessToken);
    const marked = await markRead(accessToken, mine.id);

    for (const res of [listed, marked]) {
      assertError(res, 401, UNAUTHENTICATED);
      assertNoNotification(res, mine);
    }
    assert.equal((await storedOne(mine)).read, false);
  });

  for (const role of ROLES) {
    it(`rejects a still-valid token as soon as the ${role} account is deactivated, and accepts it again once reactivated`, SLOW, async () => {
      const user = await createUser(role);
      const mine = await notify(user);
      const { accessToken } = await login(user);
      assertList(await list(accessToken), user, [mine]);

      await updateUser(user, { isActive: false });
      const listed = await list(accessToken);
      const marked = await markRead(accessToken, mine.id);

      for (const res of [listed, marked]) {
        assertError(res, 401, UNAUTHENTICATED);
        assertNoNotification(res, mine);
      }
      assert.equal((await storedOne(mine)).read, false);

      await updateUser(user, { isActive: true });
      assertMarked(await markRead(accessToken, mine.id), user, mine);
      assertList(await list(accessToken), user, [{ ...mine, read: true }]);
    });
  }
});

describe('the feature has two endpoints and no other', () => {
  let user;
  let victim;
  let mine;
  let theirs;
  let attempts;

  before(async () => {
    user = await createUser('student');
    victim = await createUser('advisor');
    mine = await notify(user);
    theirs = await notify(victim);
    const forged = { user: victim.id, title: 'Forged title', message: 'Forged message', read: false };
    attempts = [
      ['post', NOTIFICATIONS, forged],
      ['post', NOTIFICATIONS, { ...forged, user: user.id }],
      ['put', NOTIFICATIONS, { read: true }],
      ['patch', NOTIFICATIONS, { read: true }],
      ['delete', NOTIFICATIONS],
      ['get', `${NOTIFICATIONS}/${mine.id}`],
      ['get', `${NOTIFICATIONS}/${theirs.id}`],
      ['put', `${NOTIFICATIONS}/${mine.id}`, { title: 'Changed', read: true }],
      ['patch', `${NOTIFICATIONS}/${mine.id}`, { title: 'Changed', read: true }],
      ['delete', `${NOTIFICATIONS}/${mine.id}`],
      ['delete', `${NOTIFICATIONS}/${theirs.id}`],
      ['get', `${NOTIFICATIONS}/${mine.id}/read`],
      ['post', `${NOTIFICATIONS}/${mine.id}/read`],
      ['put', `${NOTIFICATIONS}/${mine.id}/read`],
      ['delete', `${NOTIFICATIONS}/${mine.id}/read`],
      ['patch', `${NOTIFICATIONS}/${mine.id}/unread`],
      ['patch', `${NOTIFICATIONS}/read`],
      ['patch', `${NOTIFICATIONS}/read-all`],
      ['get', `${NOTIFICATIONS}/user/${victim.id}`],
      ['get', `${NOTIFICATIONS}/unread`],
      ['get', `/api/users/${victim.id}/notifications`],
      ['get', '/api/users/me/notifications'],
    ];
  }, SLOW);

  it('answers every other method and path with 404 { message: "Not Found" } to a logged-in user, and changes nothing', VERY_SLOW, async () => {
    const token = await tokenOf(user);
    const before = await stored();

    for (const [method, path, body] of attempts) {
      const req = api()[method](path).set('Authorization', `Bearer ${token}`);
      const res = await (body ? req.send(body) : req);
      assert.equal(res.status, 404, `${method.toUpperCase()} ${path} answered ${res.status}: ${res.text}`);
      assertError(res, 404, 'Not Found');
      assertNoNotification(res, mine, theirs);
    }

    assert.deepEqual(await stored(), before);
    assertList(await list(token), user, [mine]);
  });

  it('answers the same requests without a token with an error and changes nothing (401 or 404 is reported, not asserted)', VERY_SLOW, async (t) => {
    const before = await stored();
    const statuses = new Map();

    for (const [method, path, body] of attempts) {
      const req = api()[method](path);
      const res = await (body ? req.send(body) : req);
      assert.equal([401, 404].includes(res.status), true, `${method.toUpperCase()} ${path} answered ${res.status}: ${res.text}`);
      assertError(res, res.status);
      assertNoNotification(res, mine, theirs);
      const under = path.startsWith(NOTIFICATIONS) ? 'under /api/notifications' : 'under /api/users';
      statuses.set(`${under}: ${res.status} ${JSON.stringify(res.body)}`, (statuses.get(`${under}: ${res.status} ${JSON.stringify(res.body)}`) ?? 0) + 1);
    }

    assert.deepEqual(await stored(), before);
    for (const [answer, count] of statuses) t.diagnostic(`${count} request(s) ${answer}`);
  });
});

describe('the response body', () => {
  const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;
  // Stored on an account, or shown by other endpoints, but no part of a notification
  const ACCOUNT_KEYS = ['password', 'gucEmail', 'email', 'fullName', 'name', 'role', 'isActive', 'studentId'];

  it('names every key of the list in camelCase, with the id under "id" as every other module does (CLAUDE.md convention 6)', SLOW, async () => {
    const user = await createUser('student');
    const row = await notify(user);

    const res = await list(await tokenOf(user));

    assertOk(res);
    const keys = [...new Set(keysOf(res.body))];
    assert.deepEqual(keys.filter((key) => !CAMEL_CASE.test(key)), [], 'these keys of the list are not camelCase');
    assert.equal(res.body.notifications[0].id, row.id);
  });

  it('names every key of the mark-as-read answer in camelCase, with the id under "id" (CLAUDE.md convention 6)', SLOW, async () => {
    const user = await createUser('advisor');
    const row = await notify(user);

    const res = await markRead(await tokenOf(user), row.id);

    assertOk(res);
    const keys = [...new Set(keysOf(res.body))];
    assert.deepEqual(keys.filter((key) => !CAMEL_CASE.test(key)), [], 'these keys of the answer are not camelCase');
    assert.equal(res.body.notification.id, row.id);
  });

  it('carries nothing of any account: no name, email, role or password, and no id but the caller\'s own', SLOW, async (t) => {
    const user = await createUser('student', { studentType: 'advising', fullName: 'Leak Check Student' });
    const stranger = await createUser('advisor', { fullName: 'Leak Check Advisor' });
    const row = await notify(user);
    await notify(stranger);
    const token = await tokenOf(user);

    const responses = [await list(token), await markRead(token, row.id)];

    for (const res of responses) {
      assertOk(res);
      assert.deepEqual(keysOf(res.body).filter((key) => ACCOUNT_KEYS.includes(key)), []);
      for (const account of [user, stranger]) {
        assert.equal(res.text.includes(account.gucEmail), false, `${account.gucEmail} is in the response`);
        assert.equal(res.text.includes(account.fullName), false, `the name of ${account.gucEmail} is in the response`);
      }
      assert.equal(res.text.includes(stranger.id), false, "another user's id is in the response");
      assert.equal(res.text.includes('$2'), false, 'something that looks like a password hash is in the response');
    }
    t.diagnostic(`keys of one notification in the list: ${JSON.stringify(Object.keys(responses[0].body.notifications[0]))}`);
    t.diagnostic(`keys of the mark-as-read answer: ${JSON.stringify(Object.keys(responses[1].body.notification))}`);
    t.diagnostic(`the whole list: ${responses[0].text}`);
    t.diagnostic(`the whole mark-as-read answer: ${responses[1].text}`);
  });
});

describe('a user with very many notifications', () => {
  const TOTAL = 2000;

  it(`gets all ${TOTAL} of them in one answer, newest first, each exactly once, and can mark the oldest as read`, VERY_SLOW, async (t) => {
    const user = await createUser('student');
    const other = await createUser('student');
    const token = await tokenOf(user);
    const base = Date.now() - 400 * 24 * 60 * 60 * 1000;
    // 7919 is prime, so the creation times are a shuffle of 0..TOTAL-1 seconds: storage order is not time order
    const rows = Array.from({ length: TOTAL }, (unused, i) => ({
      id: new mongoose.Types.ObjectId().toString(),
      title: `Bulk #${i}#`,
      message: `Bulk message #${i}#`,
      read: i % 3 === 0,
      createdAt: new Date(base + ((i * 7919) % TOTAL) * 1000),
    }));
    assertTestDb();
    await Notification.insertMany(rows.map(({ id, ...row }) => ({ _id: id, user: user._id, ...row })));
    assertTestDb();
    await Notification.insertMany(
      Array.from({ length: 300 }, (unused, i) => ({
        user: other._id,
        title: `Foreign #${i}#`,
        message: `Foreign message #${i}#`,
        createdAt: new Date(base + i * 1500),
      }))
    );
    const newestFirst = [...rows].sort((a, b) => b.createdAt - a.createdAt);

    const started = Date.now();
    const res = await list(token);
    const took = Date.now() - started;

    assertOk(res);
    assert.equal(res.body.notifications.length, TOTAL, 'the list is not complete');
    assert.equal(new Set(res.body.notifications.map((item) => item.id ?? item._id)).size, TOTAL, 'a notification is listed twice');
    assertList(res, user, newestFirst);
    assert.equal(res.text.includes('Foreign'), false, "another user's notification is in the list");
    t.diagnostic(`${TOTAL} notifications: one answer of ${Buffer.byteLength(res.text)} bytes in ${took} ms, no paging`);

    const oldest = newestFirst.at(-1);
    const target = oldest.read ? newestFirst.findLast((row) => !row.read) : oldest;
    assertMarked(await markRead(token, target.id), user, target);
    const afterwards = await list(token);
    assertList(afterwards, user, newestFirst.map((row) => (row.id === target.id ? { ...row, read: true } : row)));

    assertTestDb();
    await Notification.deleteMany({ user: { $in: [user._id, other._id] } });
  });
});

describe('the accounts no test touched', () => {
  it('still have exactly the notifications they started with, read and unread as stored', VERY_SLOW, async () => {
    assert.equal(crowd.length, ACTORS.length);
    for (const { user, rows } of crowd) {
      const [read, unread] = rows;
      assert.equal(read.read, true);
      assert.equal(unread.read, false);
      assertList(await list(await tokenOf(user)), user, [unread, read]);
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
