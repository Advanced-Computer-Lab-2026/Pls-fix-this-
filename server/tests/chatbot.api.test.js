// API tests for /api/chatbot against Timeplex_test, with no model and no Chroma: the agent and the
// knowledge-base search are replaced by fakes (setAgentForTests, setRetrieverForTests), so these
// tests check our side: who may ask, input checks, the rate limit, what the assistant is given for
// each student, which links reach the student, the saved chats (one per browser tab: the assistant
// only remembers the questions of the same chat), the streamed route the widget uses (its steps, and
// a failure after the first line), and the 503 when the assistant isn't set up.
// Students: Omar and Nour (advising), Laila (normal), from Team 5's fixture. Each may ask
// MESSAGES_PER_MINUTE questions a minute, refused ones included, and the whole file runs within a
// minute: Nour is kept for the rate-limit test, and the chats of other students are made directly.
// Omar uses all 10 of his; Laila uses 8.
import 'dotenv/config';
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';
import { runTool } from '../src/modules/chatbot/tools/index.js';
import { AppError } from '../src/core/errors/AppError.js';
import { MESSAGES_PER_MINUTE } from '../src/modules/chatbot/chatbot.rules.js';
import Chat from '../src/modules/chatbot/chatbot.model.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const CHATBOT = '/api/chatbot';

let world;
// What the fake agent received on its last call
let lastRun = null;
// What the knowledge-base search was last asked: { question, studentType, options }
let lastSearch = null;
// What the fake agent answers
let answer = 'Open [Payment requests](/payment-requests). Staff use [Students](/students).';

const as = (request, who) => (who ? request.set('Authorization', `Bearer ${world.tokens[who]}`) : request);
const ask = (body, who) => as(api().post(`${CHATBOT}/messages`), who).send(body);
const getChat = (chatId, who) => as(api().get(`${CHATBOT}/chats/${chatId}`), who);
const deleteChat = (chatId, who) => as(api().delete(`${CHATBOT}/chats/${chatId}`), who);
// The streamed route answers NDJSON, which supertest does not read by itself: res.body is the raw text
const askStream = (body, who) =>
  as(api().post(`${CHATBOT}/messages/stream`), who)
    .set('Accept', 'application/x-ndjson')
    .send(body)
    .buffer(true)
    .parse((res, done) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => done(null, text));
    });
const linesOf = (res) =>
  res.body
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const OBJECT_ID = /^[a-f0-9]{24}$/;
const REPLY = 'Open Payment requests. Staff use Students.';
const REPLY_LINKS = [{ label: 'Payment requests', to: '/payment-requests' }];
const DAY_MS = 24 * 60 * 60 * 1000;

// A saved chat of this student, made directly (no question asked, so no rate limit used)
const makeChat = (who, messages) =>
  Chat.create({ student: world.users[who]._id, messages, expiresAt: new Date(Date.now() + DAY_MS) });

function assertOk(res, status = 200) {
  assert.equal(res.status, status, `expected ${status} but got ${res.status}: ${res.text}`);
}

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  setRetrieverForTests(async (question, studentType, options) => {
    lastSearch = { question, studentType, options };
    return [{ title: `Entry for ${studentType}`, text: `Knowledge about: ${question}`, source: 'test.md' }];
  });
}, VERY_SLOW);

after(async () => {
  setAgentForTests(null);
  setRetrieverForTests(null);
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

beforeEach(() => {
  lastRun = null;
  setAgentForTests(async (run) => {
    lastRun = run;
    return { text: answer, toolCalls: [] };
  });
});

describe('who may use the assistant', () => {
  it('refuses a request without a token', SLOW, async () => {
    const res = await ask({ message: 'Hi' });
    assert.equal(res.status, 401);
  });

  it('refuses staff: the assistant is for students', SLOW, async () => {
    for (const who of ['advisor', 'coordinator']) {
      const res = await ask({ message: 'Hi' }, who);
      assert.equal(res.status, 403, `${who}: ${res.text}`);
    }
  });
});

describe('checking the question', () => {
  it('refuses an empty or too long message and a page that is not a path', SLOW, async () => {
    assertError(await ask({ message: '   ' }, 'omar'), 400, /message/);
    assertError(await ask({ message: 'x'.repeat(1001) }, 'omar'), 400, /message/);
    assertError(await ask({ message: 'Hi', pagePath: 'payment-requests' }, 'omar'), 400, /pagePath/);
    assert.equal(lastRun, null, 'the assistant must not run for a refused question');
  });
});

describe('answering an advising student', () => {
  it('answers with the reply and only the links this student may open', SLOW, async () => {
    const res = await ask({ message: 'How do I pay?', pagePath: '/payment-requests' }, 'omar');
    assertOk(res);
    assert.deepEqual(Object.keys(res.body).sort(), ['cards', 'chatId', 'links', 'reply']);
    assert.equal(res.body.reply, REPLY);
    assert.deepEqual(res.body.links, REPLY_LINKS);
    assert.match(res.body.chatId, OBJECT_ID);
  });

  it("gives the assistant the student's facts, pages, page on screen, rules and knowledge", SLOW, async () => {
    await ask({ message: 'What is my GPA?', pagePath: '/academic-history' }, 'omar');
    const prompt = lastRun.systemPrompt;
    assert.match(prompt, /First name: Omar\n/);
    assert.match(prompt, /Student type: advising student/);
    assert.match(prompt, /Assigned advisor: Hoda Samir/);
    assert.match(prompt, /The student is on this page now: Academic history/);
    assert.match(prompt, /a LOWER GPA is BETTER/);
    assert.match(prompt, /### Entry for advising\nKnowledge about: What is my GPA\?/);
    assert.match(prompt, /\(\/payment-requests\)/);
    assert.doesNotMatch(prompt, /\(\/schedule\/swap-groups\)/);
  });

  it('gives the assistant the advising tools, bound to the signed-in student', SLOW, async () => {
    await ask({ message: 'What do I owe?' }, 'omar');
    const names = lastRun.tools.map((tool) => tool.name);
    assert.ok(names.includes('get_payment_requests') && names.includes('get_academic_history'));
    assert.ok(!names.includes('get_swap_options'));
    assert.equal(lastRun.ctx.user.id, String(world.users.omar._id));
    assert.equal(lastRun.ctx.profile.studentId, world.users.omar.studentId);
  });

  it('answers something even when the model returns nothing', SLOW, async () => {
    answer = '';
    const res = await ask({ message: 'Hmm' }, 'omar');
    answer = 'Open [Payment requests](/payment-requests). Staff use [Students](/students).';
    assertOk(res);
    assert.match(res.body.reply, /ask it another way/);
  });
});

describe('chats: one per browser tab', () => {
  it('remembers only the questions asked in the same chat', SLOW, async () => {
    const first = await ask({ message: 'First question' }, 'omar');
    assertOk(first);
    const chatA = first.body.chatId;
    assert.match(chatA, OBJECT_ID);
    assert.deepEqual(lastRun.history, []);
    assert.deepEqual(lastSearch.options, { previousQuestion: undefined });

    const second = await ask({ message: 'Second question', chatId: chatA }, 'omar');
    assertOk(second);
    assert.equal(second.body.chatId, chatA);
    // The knowledge-base search gets the previous question of this chat, for short follow-ups
    assert.deepEqual(lastSearch, { question: 'Second question', studentType: 'advising', options: { previousQuestion: 'First question' } });
    assert.deepEqual(lastRun.history, [
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: REPLY },
    ]);

    // Another tab (or "New chat") asks without a chat id: a new chat, with nothing from chat A
    const other = await ask({ message: 'Other tab question' }, 'omar');
    assertOk(other);
    const chatB = other.body.chatId;
    assert.match(chatB, OBJECT_ID);
    assert.notEqual(chatB, chatA);
    assert.deepEqual(lastRun.history, []);
    assert.deepEqual(lastSearch.options, { previousQuestion: undefined });

    const savedA = await getChat(chatA, 'omar');
    assertOk(savedA);
    assert.deepEqual(
      savedA.body.messages.map(({ role, content, links }) => ({ role, content, links })),
      [
        { role: 'user', content: 'First question', links: [] },
        { role: 'assistant', content: REPLY, links: REPLY_LINKS },
        { role: 'user', content: 'Second question', links: [] },
        { role: 'assistant', content: REPLY, links: REPLY_LINKS },
      ]
    );
    const savedB = await getChat(chatB, 'omar');
    assertOk(savedB);
    assert.deepEqual(savedB.body.messages.map(({ content }) => content), ['Other tab question', REPLY]);
  });

  it("never reads or deletes another student's chat", SLOW, async () => {
    const omarChat = await makeChat('omar', [
      { role: 'user', content: 'Omar private question' },
      { role: 'assistant', content: 'Omar private answer' },
    ]);
    const omarChatId = String(omarChat._id);

    assertError(await getChat(omarChatId, 'laila'), 404, /Chat not found/);

    // Asking with it starts a new chat of Laila's own, without Omar's messages
    const res = await ask({ message: 'Whose chat is this?', chatId: omarChatId }, 'laila');
    assertOk(res);
    assert.notEqual(res.body.chatId, omarChatId);
    assert.deepEqual(lastRun.history, []);

    assertOk(await deleteChat(omarChatId, 'laila'), 204);
    const kept = await Chat.findById(omarChatId).lean();
    assert.deepEqual(kept.messages.map(({ content }) => content), ['Omar private question', 'Omar private answer']);
  });

  it('forgets a chat on New chat; asking in it again starts a new one', SLOW, async () => {
    const chat = await makeChat('laila', [
      { role: 'user', content: 'Old question' },
      { role: 'assistant', content: 'Old answer' },
    ]);
    const chatId = String(chat._id);
    assertOk(await getChat(chatId, 'laila'));

    assertOk(await deleteChat(chatId, 'laila'), 204);
    assertError(await getChat(chatId, 'laila'), 404, /Chat not found/);
    // Deleting it again changes nothing
    assertOk(await deleteChat(chatId, 'laila'), 204);

    // A tab that still holds the deleted id gets a new chat, without the old messages
    const res = await ask({ message: 'After New chat' }, 'laila');
    assertOk(res);
    assert.notEqual(res.body.chatId, chatId);
    assert.deepEqual(lastRun.history, []);
  });

  it('refuses a chat id that is not an id', SLOW, async () => {
    assertError(await getChat('not-an-id', 'laila'), 400, /chatId/);
    assertError(await deleteChat('not-an-id', 'laila'), 400, /chatId/);
    assertError(await ask({ message: 'Hi', chatId: 'not-an-id' }, 'laila'), 400, /chatId/);
    assert.equal(lastRun, null, 'the assistant must not run for a refused question');
  });
});

describe('answering a normal student', () => {
  it('gives the normal tools and pages, and never links an advising page', SLOW, async () => {
    const res = await ask({ message: 'How do I pay?' }, 'laila');
    assertOk(res);
    // The fake answer links Payment requests, which a normal student can't open
    assert.deepEqual(res.body.links, []);
    const names = lastRun.tools.map((tool) => tool.name);
    assert.ok(names.includes('get_swap_options') && !names.includes('get_wallet'));
    assert.match(lastRun.systemPrompt, /Student type: normal student/);
    assert.match(lastRun.systemPrompt, /### Entry for normal/);
    assert.doesNotMatch(lastRun.systemPrompt, /\(\/payment-requests\)/);
  });
});

describe('the streamed answer (what the widget uses)', () => {
  it('sends a line per step, a tool with its activity, then the same answer, and saves the turn', SLOW, async () => {
    setAgentForTests(async (run) => {
      lastRun = run;
      // As the real agent does (toLangChainTools): the model picked the timetable tool
      await runTool(
        run.tools.find((tool) => tool.name === 'get_my_timetable'),
        run.ctx,
        {}
      );
      return { text: answer, toolCalls: ['get_my_timetable'] };
    });
    const res = await askStream({ message: 'What do I have tomorrow?' }, 'laila');
    assertOk(res);
    assert.match(res.headers['content-type'], /^application\/x-ndjson/);

    const lines = linesOf(res);
    assert.deepEqual(lines.slice(0, -1), [
      { type: 'step', step: 'searching' },
      { type: 'step', step: 'thinking' },
      { type: 'step', step: 'tool', activity: 'schedule' },
      { type: 'step', step: 'thinking' },
    ]);
    const done = lines.at(-1);
    assert.deepEqual(Object.keys(done).sort(), ['cards', 'chatId', 'links', 'reply', 'type']);
    assert.equal(done.type, 'done');
    assert.equal(done.reply, REPLY);
    // Laila is a normal student: the fake answer's Payment requests link is still dropped
    assert.deepEqual(done.links, []);
    assert.match(done.chatId, OBJECT_ID);

    const saved = await Chat.findById(done.chatId).lean();
    assert.deepEqual(saved.messages.map(({ content }) => content), ['What do I have tomorrow?', REPLY]);
  });

  it('ends with an error line when the assistant fails after the steps began, and saves nothing', SLOW, async () => {
    setAgentForTests(async () => {
      throw new AppError(504, 'The assistant took too long to answer. Please try again.');
    });
    const chatsBefore = await Chat.countDocuments({ student: world.users.laila._id });
    const res = await askStream({ message: 'A slow question' }, 'laila');
    // The status was sent with the first line; the error is in the last one
    assertOk(res);
    assert.deepEqual(linesOf(res), [
      { type: 'step', step: 'searching' },
      { type: 'step', step: 'thinking' },
      { type: 'error', status: 504, message: 'The assistant took too long to answer. Please try again.' },
    ]);
    assert.equal(await Chat.countDocuments({ student: world.users.laila._id }), chatsBefore);
  });
});

describe('limits and failures', () => {
  it(`allows ${MESSAGES_PER_MINUTE} questions a minute per student, then answers 429`, SLOW, async () => {
    for (let i = 0; i < MESSAGES_PER_MINUTE; i += 1) assertOk(await ask({ message: `Question ${i}` }, 'nour'));
    assertError(await ask({ message: 'One too many' }, 'nour'), 429, /too quickly/);
    // Counted per student: another student can still ask
    assertOk(await ask({ message: 'Still fine' }, 'laila'));
  });

  it('counts streamed questions in the same limit, refused with plain JSON before any line', SLOW, async () => {
    const res = await askStream({ message: 'Streamed one too many' }, 'nour');
    assert.equal(res.status, 429);
    assert.match(res.headers['content-type'], /json/);
    assert.match(JSON.parse(res.body).message, /too quickly/);
  });

  it('answers 503 when the assistant is not set up, and saves nothing', SLOW, async () => {
    const saved = { key: process.env.OPENROUTER_API_KEY, model: process.env.CHATBOT_MODEL };
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.CHATBOT_MODEL;
    setAgentForTests(null); // the real agent: no model is configured (or LangChain isn't installed)
    try {
      const chat = await makeChat('laila', [
        { role: 'user', content: 'Earlier question' },
        { role: 'assistant', content: 'Earlier answer' },
      ]);
      const chatsBefore = await Chat.countDocuments({ student: world.users.laila._id });
      assertError(await ask({ message: 'Hello?', chatId: String(chat._id) }, 'laila'), 503);
      assert.equal((await getChat(String(chat._id), 'laila')).body.messages.length, 2);
      assert.equal(await Chat.countDocuments({ student: world.users.laila._id }), chatsBefore);
    } finally {
      if (saved.key !== undefined) process.env.OPENROUTER_API_KEY = saved.key;
      if (saved.model !== undefined) process.env.CHATBOT_MODEL = saved.model;
    }
  });
});
