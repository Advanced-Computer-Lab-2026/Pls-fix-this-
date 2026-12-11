// API tests for the advisor chat, run against Timeplex_test: who may chat, sending, the unread
// badge (no notifications), read receipts, edit/delete until seen, read-only after the advisor
// changes, privacy, and the system lines of a sick-leave cover.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError, createUser, login } from './helpers/authFixtures.js';
import { emailsTo, mockResend, TEST_FROM_NOTIFY } from './helpers/emailFixtures.js';
import User from '../src/modules/users/user.model.js';
import { Notification } from '../src/modules/notifications/notifications.model.js';
import { endCoverChats, startCoverChats } from '../src/modules/conversations/conversations.service.js';

const SLOW = { timeout: 120_000 };
const VERY_SLOW = { timeout: 300_000 };
const users = {};
const tokens = {};
const as = (who, method, path) => api()[method](`/api/conversations${path}`).set('Authorization', `Bearer ${tokens[who]}`);
const notesOf = (user) => Notification.find({ user: user._id }).lean();
// The email is sent in the background, after the answer: wait for it a little
async function mailsTo(address, count) {
  for (let i = 0; i < 50 && emailsTo(address).length < count; i += 1) await new Promise((r) => setTimeout(r, 20));
  return emailsTo(address);
}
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

  it('sends messages; the badge counts conversations with unread; no notifications', SLOW, async () => {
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
    assert.equal((await notesOf(users.advisor)).length, 0, 'new messages are not notifications');

    // An email for every message: who sent it and when, never what it says
    const mails = await mailsTo('dr.chat@guc.edu.eg', 3);
    assert.equal(mails.length, 3, 'one email per message');
    assert.equal(mails[0].from, TEST_FROM_NOTIFY);
    assert.equal(mails[0].subject, 'New message from Student One');
    assert.match(mails[0].text, /You received a message from your student Student One \(58-8001\) on \w+day \d{1,2} \w+ \d{4} at \d{1,2}:\d{2} [AP]M\./);
    for (const mail of mails) assert.doesNotMatch(`${mail.text}${mail.html}`, /Hello doctor|Can we meet|Question about my schedule/);
    assert.equal(emailsTo(users.s1.gucEmail).length, 0, 'the sender gets no email');

    const inbox = (await as('advisor', 'get', '/')).body.conversations;
    assert.equal(inbox.length, 2);
    assert.equal(inbox[0].with.fullName, 'Student Two', 'newest activity first');
    assert.equal(inbox.find((c) => c.id === chat.id).unreadCount, 2);
    assert.equal(inbox.find((c) => c.id === chat.id).lastMessage.preview, 'Can we meet?');
  });

  it('edits and deletes only own, unseen messages', SLOW, async () => {
    const list = (await as('s1', 'get', `/${chat.id}/messages`)).body;
    const [hello, meet] = list.messages;
    assertError(await as('advisor', 'patch', `/${chat.id}/messages/${hello.id}`).send({ body: 'hack' }), 403, /your own/);

    const edited = await as('s1', 'patch', `/${chat.id}/messages/${meet.id}`).send({ body: 'Can we meet tomorrow?' });
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.body.message.edited, true);

    const deleted = await as('s1', 'delete', `/${chat.id}/messages/${hello.id}`);
    assert.equal(deleted.body.message.deleted, true);
    assert.equal(deleted.body.message.body, '');
    assert.equal((await as('advisor', 'get', '/')).body.conversations.find((c) => c.id === chat.id).unreadCount, 1, 'a deleted message is no longer unread');
    assertError(await as('s1', 'patch', `/${chat.id}/messages/${hello.id}`).send({ body: 'back' }), 409, /deleted/);
  });

  it('reading marks messages seen; seen messages can no longer change', SLOW, async () => {
    // Reading the page alone changes nothing
    const page = (await as('advisor', 'get', `/${chat.id}/messages`)).body;
    assert.equal(page.conversation.unreadCount, 1);
    assert.equal(page.messages.length, 2);
    assert.equal(page.messages[0].deleted, true, 'a deleted message keeps its place');

    const read = await as('advisor', 'post', `/${chat.id}/read`);
    assert.equal(read.body.seen, 1);
    assert.equal(await badge('advisor'), 1, 'only s2 still unread');

    const mine = (await as('s1', 'get', `/${chat.id}/messages`)).body.messages;
    const meet = mine.find((m) => !m.deleted);
    assert.equal(meet.seen, true, 'read receipt');
    assertError(await as('s1', 'patch', `/${chat.id}/messages/${meet.id}`).send({ body: 'changed' }), 409, /already seen/);
    assertError(await as('s1', 'delete', `/${chat.id}/messages/${meet.id}`), 409, /already seen/);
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
    assert.match(old.conversation.readOnlyReason, /no longer your advis/);
    assert.equal((await as('advisor', 'post', `/${chat.id}/read`)).status, 200);

    const fresh = (await as('s1', 'post', '/').send({ userId: String(users.advisor2._id) })).body.conversation;
    assert.notEqual(fresh.id, chat.id);
    assert.equal(fresh.active, true);
    assert.equal((await as('advisor2', 'get', '/')).body.conversations.length, 1, 'the new advisor cannot see the old one');

    // The original advisor comes back (e.g. a sick-leave cover ends): the old conversation is active again
    await User.updateOne({ _id: users.s1._id }, { $set: { advisorId: users.advisor._id } });
    assert.equal((await as('s1', 'post', `/${chat.id}/messages`).send({ body: 'Welcome back' })).status, 201);
  });

  it('a sick-leave cover opens a chat with the temporary advisor, with system lines in both chats', SLOW, async () => {
    // s1's own advisor is Dr. Chat (chat exists); s2 has a chat too. advisor2 covers s1 until a date
    await User.updateOne({ _id: users.s1._id }, { $set: { advisorId: users.advisor2._id } });
    await startCoverChats([users.s1._id], { coverId: users.advisor2._id, advisorId: users.advisor._id, until: new Date('2099-03-05') });

    const inbox = (await as('s1', 'get', '/')).body.conversations;
    const cover = inbox.find((c) => c.with.fullName === 'Dr. Other');
    assert.ok(cover, 'the chat with the temporary advisor is there without anyone writing');
    assert.equal(cover.temporary, true, 'marked as the temporary advisor');
    assert.equal(cover.active, true);
    assert.equal(cover.unreadCount, 0, 'a system line is never unread');
    assert.equal(cover.lastMessage.system, true);
    const coverMessages = (await as('s1', 'get', `/${cover.id}/messages`)).body.messages;
    assert.equal(coverMessages.length, 1);
    assert.equal(coverMessages[0].system, true);
    assert.equal(coverMessages[0].mine, false);
    assert.match(coverMessages[0].body, /Dr\. Other is your temporary advisor while Dr\. Chat is on sick leave \(expected back 5 March 2099\)/);
    assertError(await as('advisor2', 'patch', `/${cover.id}/messages/${coverMessages[0].id}`).send({ body: 'x' }), 403);

    const own = (await as('s1', 'get', `/${chat.id}/messages`)).body;
    assert.equal(own.conversation.active, false);
    assert.match(own.messages.at(-1).body, /Dr\. Chat is on sick leave, so this chat is read-only/);
    assert.equal((await as('advisor2', 'post', `/${cover.id}/messages`).send({ body: 'Hi, I am covering.' })).status, 201);

    // Back: the cover's chat says it ended (and is read-only), the own one says the advisor is back
    await User.updateOne({ _id: users.s1._id }, { $set: { advisorId: users.advisor._id } });
    await endCoverChats([users.s1._id], { coverId: users.advisor2._id, advisorId: users.advisor._id });
    const ended = (await as('s1', 'get', `/${cover.id}/messages`)).body;
    assert.equal(ended.conversation.active, false);
    assert.match(ended.messages.at(-1).body, /Dr\. Chat is back as your advisor/);
    const back = (await as('s1', 'get', `/${chat.id}/messages`)).body;
    assert.equal(back.conversation.active, true);
    assert.match(back.messages.at(-1).body, /Dr\. Chat is back\. You can message them here again/);
    assert.equal((await notesOf(users.s1)).length, 0, 'chat lines are not notifications');
  });
});
