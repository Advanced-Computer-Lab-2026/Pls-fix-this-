// API tests for /api/chatbot against Timeplex_test, with no model and no Chroma: the agent and the
// knowledge-base search are replaced by fakes (setAgentForTests, setRetrieverForTests), so these
// tests check our side: who may ask, input checks, the rate limit, what the assistant is given for
// each student, which links reach the student, the saved conversation, and the 503 when the
// assistant isn't set up. Students: Omar and Nour (advising), Laila (normal), from Team 5's fixture.
import 'dotenv/config';
import { describe, it, before, after, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api, assertError } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';
import { MESSAGES_PER_MINUTE } from '../src/modules/chatbot/chatbot.rules.js';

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
const conversation = (who) => as(api().get(`${CHATBOT}/conversation`), who);
const startOver = (who) => as(api().delete(`${CHATBOT}/conversation`), who);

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
    assert.deepEqual(res.body, {
      reply: 'Open Payment requests. Staff use Students.',
      links: [{ label: 'Payment requests', to: '/payment-requests' }],
    });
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

  it('keeps the conversation, sends the earlier messages along, and forgets it on Start over', SLOW, async () => {
    assertOk(await startOver('omar'), 204);
    await ask({ message: 'First question' }, 'omar');
    assert.deepEqual(lastSearch.options, { previousQuestion: undefined });
    await ask({ message: 'Second question' }, 'omar');
    // The knowledge-base search gets the student's previous question, for short follow-ups
    assert.deepEqual(lastSearch, { question: 'Second question', studentType: 'advising', options: { previousQuestion: 'First question' } });
    assert.deepEqual(lastRun.history, [
      { role: 'user', content: 'First question' },
      { role: 'assistant', content: 'Open Payment requests. Staff use Students.' },
    ]);

    const saved = await conversation('omar');
    assertOk(saved);
    assert.deepEqual(
      saved.body.messages.map(({ role, content, links }) => ({ role, content, links })),
      [
        { role: 'user', content: 'First question', links: [] },
        { role: 'assistant', content: 'Open Payment requests. Staff use Students.', links: [{ label: 'Payment requests', to: '/payment-requests' }] },
        { role: 'user', content: 'Second question', links: [] },
        { role: 'assistant', content: 'Open Payment requests. Staff use Students.', links: [{ label: 'Payment requests', to: '/payment-requests' }] },
      ]
    );

    assertOk(await startOver('omar'), 204);
    assert.deepEqual((await conversation('omar')).body, { messages: [] });
  });

  it('answers something even when the model returns nothing', SLOW, async () => {
    answer = '';
    const res = await ask({ message: 'Hmm' }, 'omar');
    answer = 'Open [Payment requests](/payment-requests). Staff use [Students](/students).';
    assertOk(res);
    assert.match(res.body.reply, /ask it another way/);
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

describe('limits and failures', () => {
  it(`allows ${MESSAGES_PER_MINUTE} questions a minute per student, then answers 429`, SLOW, async () => {
    for (let i = 0; i < MESSAGES_PER_MINUTE; i += 1) assertOk(await ask({ message: `Question ${i}` }, 'nour'));
    assertError(await ask({ message: 'One too many' }, 'nour'), 429, /too quickly/);
    // Counted per student: another student can still ask
    assertOk(await ask({ message: 'Still fine' }, 'laila'));
  });

  it('answers 503 when the assistant is not set up, and saves nothing', SLOW, async () => {
    const saved = { key: process.env.OPENROUTER_API_KEY, model: process.env.CHATBOT_MODEL };
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.CHATBOT_MODEL;
    setAgentForTests(null); // the real agent: no model is configured (or LangChain isn't installed)
    try {
      const before = (await conversation('laila')).body.messages.length;
      assertError(await ask({ message: 'Hello?' }, 'laila'), 503);
      assert.equal((await conversation('laila')).body.messages.length, before);
    } finally {
      if (saved.key !== undefined) process.env.OPENROUTER_API_KEY = saved.key;
      if (saved.model !== undefined) process.env.CHATBOT_MODEL = saved.model;
    }
  });
});
