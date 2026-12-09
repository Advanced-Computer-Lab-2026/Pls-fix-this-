// API tests for the advisor chat, run against Timeplex_test: who may chat, sending, the unread
// badge, one notification per conversation, read receipts, edit/delete until seen, read-only after
// the advisor changes, and privacy.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import User from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';

const SLOW = { timeout: 120_000 };
const VERY_SLOW = { timeout: 300_000 };
const users = {};
const tokens = {};
const as = (who, method, path) => api()[method](`/api/conversations${path}`).set('Authorization', `Bearer ${tokens[who]}`);
const messageNotes = (user) => Notification.find({ user: user._id, type: 'message' }).sort({ createdAt: -1 }).lean();
const badge = async (who) => (await as(who, 'get', '/unread-count')).body.unreadConversations;

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  users.advisor = await createUser('advisor', { fullName: 'Dr. Chat', gucEmail: 'dr.chat@guc.edu.eg', inAdvisingSystem: true });
  users.advisor2 = await createUser('advisor', { fullName: 'Dr. Other', gucEmail: 'dr.other@guc.edu.eg', inAdvisingSystem: true });
  users.s1 = await createUser('student', { studentId: '58-8001', fullName: 'Student One', studentType: 'advising', advisorId: users.advisor._id });
  users.s2 = await createUser('student', { studentId: '58-8002', fullName: 'Student Two', studentType: 'advising', advisorId: users.advisor._id });
  users.normal = await createUser('student', { studentId: '58-8003', studentType: 'normal' });
  users.coordinator = await createUser('coordinator');
  for (const who of Object.keys(users)) tokens[who] = (await login(users[who])).accessToken;
}, VERY_SLOW);

after(async () => {
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
});

describe('Advisor chat', () => {
  let chat; // s1 ↔ advisor
  let chat2; // s2 ↔ advisor

  it('only an advising student and their current advisor can open a conversation', SLOW, async () => {
    assertError(await as('s1', 'post', '/').send({ userId: String(users.advisor2._id) }), 403, /not this student's current advisor/);
    assertError(await as('normal', 'post', '/').send({ userId: String(users.advisor._id) }), 403, /advising students/);
    assertError(await as('coordinator', 'post', '/').send({ userId: String(users.s1._id) }), 403);
    assertError(await as('advisor2', 'post', '/').send({ userId: String(users.s1._id) }), 403);
    assertError(await as('advisor', 'post', '/').send({}), 400, /Choose the student/);
    assertError(await as('advisor', 'post', '/').send({ studentId: '58-0000' }), 404, /No student/);

    const res = await as('s1', 'post', '/').send({ userId: String(users.advisor._id) });
    assert.equal(res.status, 200, res.text);
    chat = res.body.conversation;
    assert.equal(chat.with.fullName, 'Dr. Chat');
    assert.equal(chat.myRole, 'student');
    assert.equal(chat.active, true);
    // Opening again (or from the advisor's side) gives the same one conversation
    const again = await as('advisor', 'post', '/').send({ userId: String(users.s1._id) });
    assert.equal(again.body.conversation.id, chat.id);
    assert.equal(again.body.conversation.with.fullName, 'Student One');
    // A student can just ask for "my advisor"; an advisor can name the student by GUC ID
    assert.equal((await as('s1', 'post', '/').send({})).body.conversation.id, chat.id);
    chat2 = (await as('advisor', 'post', '/').send({ studentId: '58-8002' })).body.conversation;
    assert.equal(chat2.with.studentId, '58-8002');
    assert.equal(chat2.with.major, users.s2.major);
  });

  it('sends messages; the badge counts conversations with unread; one notification per conversation', SLOW, async () => {
    assertError(await as('s1', 'post', `/${chat.id}/messages`).send({ body: '   ' }), 400, /empty/);
    assertError(await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'x'.repeat(2001) }), 400, /2000/);

    const first = await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'Hello doctor' });
    assert.equal(first.status, 201, first.text);
    assert.equal(first.body.message.mine, true);
    assert.equal(first.body.message.seen, false);
    await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'Can we meet?' });
    await as('s2', 'post', `/${chat2.id}/messages`).send({ body: 'Question about my schedule' });

    assert.equal(await badge('advisor'), 2, 'two conversations, three messages');
    assert.equal(await badge('s1'), 0, 'my own messages are not unread for me');
    const notes = await messageNotes(users.advisor);
    assert.equal(notes.length, 2, 'one notification per conversation, not per message');
    const fromS1 = notes.find((n) => n.title.includes('Student One'));
    assert.equal(fromS1.title, 'New messages from Student One');
    assert.match(fromS1.message, /2 unread messages: “Can we meet\?”/);

    const inbox = (await as('advisor', 'get', '/')).body.conversations;
    assert.equal(inbox.length, 2);
    assert.equal(inbox[0].with.fullName, 'Student Two', 'newest activity first');
    assert.equal(inbox.find((c) => c.id === chat.id).unreadCount, 2);
    assert.equal(inbox.find((c) => c.id === chat.id).lastMessage.preview, 'Can we meet?');
  });

  it('edits and deletes only own, unseen messages; the notification follows', SLOW, async () => {
    const list = (await as('s1', 'get', `/${chat.id}/messages`)).body;
    const [hello, meet] = list.messages;
    assertError(await as('advisor', 'patch', `/${chat.id}/messages/${hello.id}`).send({ body: 'hack' }), 403, /your own/);

    const edited = await as('s1', 'patch', `/${chat.id}/messages/${meet.id}`).send({ body: 'Can we meet tomorrow?' });
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.body.message.edited, true);
    assert.match((await messageNotes(users.advisor)).find((n) => n.title.includes('Student One')).message, /tomorrow/);

    const deleted = await as('s1', 'delete', `/${chat.id}/messages/${hello.id}`);
    assert.equal(deleted.body.message.deleted, true);
    assert.equal(deleted.body.message.body, '');
    assert.match((await messageNotes(users.advisor)).find((n) => n.title.includes('Student One')).message, /^1 unread message:/);
    assertError(await as('s1', 'patch', `/${chat.id}/messages/${hello.id}`).send({ body: 'back' }), 409, /deleted/);
  });

  it('reading marks messages seen and the notification read; seen messages can no longer change', SLOW, async () => {
    // Reading the page alone changes nothing
    const page = (await as('advisor', 'get', `/${chat.id}/messages`)).body;
    assert.equal(page.conversation.unreadCount, 1);
    assert.equal(page.messages.length, 2);
    assert.equal(page.messages[0].deleted, true, 'a deleted message keeps its place');

    const read = await as('advisor', 'post', `/${chat.id}/read`);
    assert.equal(read.body.seen, 1);
    assert.equal(await badge('advisor'), 1, 'only s2 still unread');
    assert.equal((await messageNotes(users.advisor)).find((n) => n.title.includes('Student One')).read, true);

    const mine = (await as('s1', 'get', `/${chat.id}/messages`)).body.messages;
    const meet = mine.find((m) => !m.deleted);
    assert.equal(meet.seen, true, 'read receipt');
    assertError(await as('s1', 'patch', `/${chat.id}/messages/${meet.id}`).send({ body: 'changed' }), 409, /already seen/);
    assertError(await as('s1', 'delete', `/${chat.id}/messages/${meet.id}`), 409, /already seen/);

    // A new message after reading creates a fresh notification; the read one stays as history
    await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'Thanks!' });
    const notes = (await messageNotes(users.advisor)).filter((n) => n.title.includes('Student One'));
    assert.equal(notes.length, 2);
    assert.equal(notes[0].read, false);
    assert.equal(notes[0].title, 'New message from Student One');
  });

  it('is private: no one else can read or write it', SLOW, async () => {
    assertError(await as('s2', 'get', `/${chat.id}/messages`), 404);
    assertError(await as('advisor2', 'post', `/${chat.id}/messages`).send({ body: 'hi' }), 404);
    assertError(await as('coordinator', 'get', '/'), 403);
  });

  it('becomes read-only when the advisor changes; the new advisor gets a fresh conversation', SLOW, async () => {
    await User.updateOne({ _id: users.s1._id }, { $set: { advisorId: users.advisor2._id } });
    assertError(await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'still there?' }), 409, /read-only/);
    assertError(await as('advisor', 'post', `/${chat.id}/messages`).send({ body: 'hello' }), 409, /read-only/);
    // Still readable and markable as read by both
    const old = (await as('s1', 'get', `/${chat.id}/messages`)).body;
    assert.equal(old.conversation.active, false);
    assert.match(old.conversation.readOnlyReason, /read-only/);
    assert.equal((await as('advisor', 'post', `/${chat.id}/read`)).status, 200);

    const fresh = (await as('s1', 'post', '/').send({ userId: String(users.advisor2._id) })).body.conversation;
    assert.notEqual(fresh.id, chat.id);
    assert.equal(fresh.active, true);
    assert.equal((await as('advisor2', 'get', '/')).body.conversations.length, 1, 'the new advisor cannot see the old one');

    // The original advisor comes back (e.g. a sick-leave cover ends): the old conversation is active again
    await User.updateOne({ _id: users.s1._id }, { $set: { advisorId: users.advisor._id } });
    assert.equal((await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'Welcome back' })).status, 201);
  });
});
