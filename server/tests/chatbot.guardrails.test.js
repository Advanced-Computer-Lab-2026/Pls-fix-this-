// The assistant's guardrails (agent/guardrails.js, chatbot.rules.js "Guardrails"), with no network:
// the rules that refuse clear code and math questions and never an Advisely one, the topic check's
// decision (and that it lets questions through when it fails), and the three middlewares inside a
// real LangChain createAgent driven by LangChain's fake chat models (@langchain/core/testing).
import { after, afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { AIMessage } from '@langchain/core/messages';
import { fakeModel } from '@langchain/core/testing';
import {
  TOPIC_REFUSALS,
  compactResult,
  guardAllowedEmails,
  looksLikeCode,
  obviousOffTopic,
  parseGuardVerdict,
  topicRefusal,
} from '../src/modules/chatbot/chatbot.rules.js';
import { checkTopic, lastTurn, topicCheckMessage } from '../src/modules/chatbot/agent/guardrails.js';
import { MAX_TOOL_ROUNDS, runAgent } from '../src/modules/chatbot/agent/agent.js';
import { setChatModelForTests, setGuardModelForTests } from '../src/config/chatbot.js';

const ADVISOR_EMAIL = 'hoda.samir@guc.edu.eg';
const ADVISING_CTX = {
  user: { id: 'u1', role: 'Student' },
  profile: { studentType: 'advising', assignedAdvisor: { fullName: 'Hoda Samir', gucEmail: ADVISOR_EMAIL } },
};
const NORMAL_CTX = { user: { id: 'u2', role: 'Student' }, profile: { studentType: 'normal' } };

describe('the guard rules', () => {
  it('refuse clear coding and math questions in English, Franco-Arabic and Arabic', () => {
    const cases = {
      code: [
        'Write a Python function that reverses a string',
        'fix my java code please',
        'can you debug this loop',
        'def f(x): return x*2',
        'how do I write a for loop in C++',
        'SELECT name FROM students WHERE gpa > 3',
        'explain recursion in python',
        'ekteb code java by3ml sort',
        'اكتب لي كود بايثون',
      ],
      math: [
        'solve 2x + 5 = 17',
        'what is 12*7',
        '2+2=?',
        'find the derivative of x^2',
        'what is the integral of sin x',
        '7el el mas2ala di',
        'حل المعادلة ٢س + ٥ = ١٧',
      ],
    };
    for (const [category, questions] of Object.entries(cases)) {
      for (const question of questions) assert.equal(obviousOffTopic(question), category, question);
    }
  });

  it('never refuse a question about the website or the student’s own studies (the topic check reads those)', () => {
    const onTopic = [
      "I didn't get the OTP code",
      'what is the course code of Databases?',
      'how do I fix my schedule clash',
      'what GPA do I need to leave probation?',
      "what's 18 + 3 credit hours, am I over my allowance?",
      'what are the prerequisites of CSEN 701?',
      'when is the swap deadline? 2026-12-09',
      'my class is 08:15-09:45',
      'I paid EGP 1,500',
      'how do I select a course from the list',
      'can I write a note in the slot change request?',
      'ezay adfa3 el fees',
      'كام ساعة فاضلالي عشان اتخرج',
      'and the second one?',
      'hi',
      '18',
      '9/12',
    ];
    for (const question of onTopic) assert.equal(obviousOffTopic(question), null, question);
  });

  it("read the topic check's one word, and nothing else", () => {
    assert.equal(parseGuardVerdict('ALLOW'), 'allow');
    assert.equal(parseGuardVerdict(' block.\n'), 'block');
    assert.equal(parseGuardVerdict('Allow or block?'), null);
    assert.equal(parseGuardVerdict(''), null);
    assert.equal(parseGuardVerdict(undefined), null);
  });

  it('refuse in Arabic for Arabic letters, list only the student type’s features, and never send a normal student to an advisor', () => {
    assert.equal(topicRefusal('اكتب كود', 'advising'), TOPIC_REFUSALS.advising.ar);
    assert.equal(topicRefusal('write code', 'advising'), TOPIC_REFUSALS.advising.en);
    assert.equal(topicRefusal('ekteb code', 'normal'), TOPIC_REFUSALS.normal.en);
    assert.equal(topicRefusal('write code'), TOPIC_REFUSALS.normal.en);
    for (const text of Object.values(TOPIC_REFUSALS.normal)) assert.doesNotMatch(text, /advisor|payments?|مرشد|مدفوعات/i);
  });

  it('spot code in an answer, but not numbered steps or course codes', () => {
    assert.equal(looksLikeCode('Here:\n```python\nprint(1)\n```'), true);
    assert.equal(looksLikeCode('def reverse(s):\n    return s[::-1]\nprint(reverse("ab"))'), true);
    assert.equal(looksLikeCode('1. Open My schedule.\n2. Press Print.\nCSEN 701 is on Sunday.'), false);
  });

  it('show only the assigned advisor’s email, and drop every email key from tool results', () => {
    assert.deepEqual(guardAllowedEmails(ADVISING_CTX.profile), [ADVISOR_EMAIL]);
    assert.deepEqual(guardAllowedEmails(NORMAL_CTX.profile), []);
    const result = compactResult({ name: 'Hoda', advisorEmail: 'x@guc.edu.eg', contact: { studentEmail: 'y@guc.edu.eg' } });
    assert.deepEqual(result, { name: 'Hoda', contact: {} });
  });
});

describe('the topic check', () => {
  afterEach(() => mock.restoreAll());

  const turn = { question: 'what is the capital of France?', previousQuestion: '', previousAnswer: '' };

  it('refuses by the rules without asking the model', async () => {
    const classify = mock.fn(async () => 'allow');
    assert.deepEqual(await checkTopic({ ...turn, question: 'write a python function' }, { classify }), {
      allowed: false,
      by: 'rules',
      category: 'code',
    });
    assert.equal(classify.mock.callCount(), 0);
  });

  it("follows the model's ALLOW or BLOCK", async () => {
    assert.deepEqual(await checkTopic(turn, { classify: async () => 'block' }), { allowed: false, by: 'model' });
    assert.deepEqual(await checkTopic(turn, { classify: async () => 'allow' }), { allowed: true, by: 'model' });
  });

  it('lets the question through when the check fails or answers neither word', async () => {
    const warn = mock.method(console, 'warn', () => {});
    const failing = async () => {
      throw new Error('429 Too Many Requests');
    };
    assert.deepEqual(await checkTopic(turn, { classify: failing }), { allowed: true, by: 'fail-open' });
    assert.deepEqual(await checkTopic(turn, { classify: async () => null }), { allowed: true, by: 'fail-open' });
    assert.equal(warn.mock.callCount(), 2);
  });

  it('reads the latest message with the turn before it, cutting long ones', () => {
    const messages = [
      { type: 'human', content: 'what do I have on Sunday?' },
      { type: 'ai', content: `CSEN 701 at 08:15 and DMET 501 at 10:00. ${'x'.repeat(400)}` },
      { type: 'human', content: 'and the second one?' },
    ];
    const last = lastTurn(messages);
    assert.equal(last.question, 'and the second one?');
    assert.equal(last.previousQuestion, 'what do I have on Sunday?');
    const text = topicCheckMessage(last);
    assert.match(text, /^Previous question: what do I have on Sunday\?\nPrevious answer: CSEN 701.*…\nLatest message: and the second one\?$/s);
    assert.ok(text.length < 420);
    assert.equal(topicCheckMessage(lastTurn([{ type: 'human', content: 'hi' }])), 'Latest message: hi');
  });
});

describe('the guardrails inside the LangChain agent (fake models)', () => {
  afterEach(() => {
    setChatModelForTests(null);
    setGuardModelForTests(null);
    mock.restoreAll();
  });
  after(() => {
    setChatModelForTests(null);
    setGuardModelForTests(null);
  });

  const ask = (message, { ctx = ADVISING_CTX, history = [], tools = [] } = {}) =>
    runAgent({ systemPrompt: 'You are a test assistant.', history, message, tools, ctx });

  it('refuses a clear coding question before either model runs', async () => {
    const agentModel = fakeModel().respond(new AIMessage('never'));
    const guardModel = fakeModel().respond(new AIMessage('ALLOW'));
    setChatModelForTests(agentModel);
    setGuardModelForTests(guardModel);
    const result = await ask('Write a Python function that sorts a list', { ctx: NORMAL_CTX });
    assert.deepEqual(result, { text: TOPIC_REFUSALS.normal.en, toolCalls: [], guardrail: 'topic' });
    assert.equal(agentModel.callCount, 0);
    assert.equal(guardModel.callCount, 0);
  });

  it('refuses what the topic check blocks, judging a follow-up with the previous turn', async () => {
    const agentModel = fakeModel().respond(new AIMessage('never'));
    const guardModel = fakeModel().respond(new AIMessage('BLOCK'));
    setChatModelForTests(agentModel);
    setGuardModelForTests(guardModel);
    const history = [
      { role: 'user', content: 'Who won the World Cup in 2022?' },
      { role: 'assistant', content: 'Sorry, I can only help with Advisely.' },
    ];
    const result = await ask('and in 2018?', { history });
    assert.equal(result.text, TOPIC_REFUSALS.advising.en);
    assert.equal(result.guardrail, 'topic');
    assert.equal(agentModel.callCount, 0);
    const seen = guardModel.calls[0].messages.map((message) => message.content).join('\n');
    assert.match(seen, /Previous question: Who won the World Cup in 2022\?/);
    assert.match(seen, /Latest message: and in 2018\?/);
  });

  it('answers what the topic check allows, and still answers when the check fails', async () => {
    setChatModelForTests(fakeModel().respond(new AIMessage('Open My schedule from the menu bar.')));
    setGuardModelForTests(fakeModel().respond(new AIMessage('ALLOW')));
    assert.deepEqual(await ask('where is my schedule?'), {
      text: 'Open My schedule from the menu bar.',
      toolCalls: [],
      guardrail: null,
    });

    mock.method(console, 'warn', () => {});
    setChatModelForTests(fakeModel().respond(new AIMessage('Your swap deadline is in Coming up.')));
    setGuardModelForTests(fakeModel().alwaysThrow(new Error('503 from the provider')));
    const result = await ask('when is the swap deadline?');
    assert.equal(result.text, 'Your swap deadline is in Coming up.');
    assert.equal(result.guardrail, null);
  });

  it('replaces an answer that is code with the refusal', async () => {
    setChatModelForTests(fakeModel().respond(new AIMessage('Sure:\n```js\nconsole.log(gpa)\n```')));
    setGuardModelForTests(fakeModel().respond(new AIMessage('ALLOW')));
    const result = await ask('how is my GPA computed?');
    assert.deepEqual(result, { text: TOPIC_REFUSALS.advising.en, toolCalls: [], guardrail: 'answer' });
  });

  it('leaves room for 5 rounds of tool calls with the guardrails in the graph, and stops a 6th', async () => {
    const lookup = {
      name: 'get_note',
      description: 'A note',
      schema: { type: 'object', properties: {} },
      run: async () => ({ note: 'ok' }),
    };
    const rounds = (count) => {
      let model = fakeModel();
      for (let round = 0; round < count; round += 1) model = model.respondWithTools([{ name: 'get_note', args: {} }]);
      return model.respond(new AIMessage('Done.'));
    };
    setGuardModelForTests(fakeModel().respond(new AIMessage('ALLOW')).respond(new AIMessage('ALLOW')));

    setChatModelForTests(rounds(MAX_TOOL_ROUNDS));
    const result = await ask('what is my next step?', { tools: [lookup] });
    assert.equal(result.text, 'Done.');
    assert.equal(result.toolCalls.length, MAX_TOOL_ROUNDS);

    setChatModelForTests(rounds(MAX_TOOL_ROUNDS + 1));
    await assert.rejects(ask('what is my next step?', { tools: [lookup] }), { status: 502 });
  });

  it("hides email addresses from tool results and answers, except the student's advisor's", async () => {
    const lookup = {
      name: 'get_note',
      description: 'A note',
      schema: { type: 'object', properties: {} },
      run: async () => ({ note: `Ask other.person@guc.edu.eg or your advisor ${ADVISOR_EMAIL}` }),
    };
    const agentModel = fakeModel()
      .respondWithTools([{ name: 'get_note', args: {} }])
      .respond(new AIMessage(`Email your advisor at ${ADVISOR_EMAIL}, not someone.else@student.guc.edu.eg.`));
    setChatModelForTests(agentModel);
    setGuardModelForTests(fakeModel().respond(new AIMessage('ALLOW')));
    const result = await ask('who do I contact?', { tools: [lookup] });

    const toolMessage = agentModel.calls[1].messages.find((message) => message.type === 'tool' || message.getType?.() === 'tool');
    assert.match(toolMessage.content, /Ask \[REDACTED_EMAIL\] or your advisor hoda\.samir@guc\.edu\.eg/);
    assert.equal(result.text, `Email your advisor at ${ADVISOR_EMAIL}, not [REDACTED_EMAIL].`);
    assert.deepEqual(result.toolCalls, ['get_note']);
  });
});
