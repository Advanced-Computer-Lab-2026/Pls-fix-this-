// The chatbot's Living plan tools against Timeplex_test, with the real plan_recovery service and a
// fake model: what the model reads, the card the widget gets (the whole plan-recovery response), the
// streamed answer carrying it, and the chat keeping it. Same world as plan_recovery.api.test.js:
//   Omar 58-1001 (advising) failed NETW 501 (FF, planned Winter 2024/2025) and CSEN 102 (outside the
//   plan); his accepted plan has DMET 501 and CSEN 201 (needs CSEN 102) in Spring 2026/2027.
import 'dotenv/config';
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_DB_NAME, buildIndexes, clearTestDb, connectTestDb, dropTestDb } from './helpers/testDb.js';
import { api } from './helpers/authFixtures.js';
import { mockResend } from './helpers/emailFixtures.js';
import { buildTeam5World } from './helpers/team5Fixtures.js';
import Course from '../src/modules/courses/courses.model.js';
import GraduationPlan from '../src/modules/graduation_plans/graduation_plans.model.js';
import PlanRecovery from '../src/modules/plan_recovery/plan_recovery.model.js';
import { getProfile } from '../src/modules/users/users.service.js';
import { ALL_TOOLS, runTool, toolsFor, withCards } from '../src/modules/chatbot/tools/index.js';
import { setAgentForTests } from '../src/modules/chatbot/agent/agent.js';
import { setRetrieverForTests } from '../src/modules/chatbot/knowledge/retriever.js';

const SLOW = { timeout: 60_000 };
const VERY_SLOW = { timeout: 300_000 };
const LIVING_PLAN_TOOLS = ['get_living_plan', 'what_if_living_plan', 'preview_living_plan_path'];

let world;
const ctx = {};

async function contextOf(user) {
  const reqUser = { id: String(user._id), name: user.fullName, email: user.gucEmail, role: user.role };
  return { user: reqUser, profile: await getProfile(reqUser.id) };
}

// Runs a tool as the assistant would: the model's JSON text, and the cards the widget gets
async function runLivingPlanTool(who, name, input = {}) {
  const cards = [];
  const [definition] = withCards(
    ALL_TOOLS.filter((tool) => tool.name === name),
    cards
  );
  const text = await runTool(definition, ctx[who], input);
  assert.doesNotMatch(text, /[a-f0-9]{24}/, `${name} leaked an id`);
  return { forModel: JSON.parse(text), cards };
}

const planned = (course) => ({ courseCode: course.code, courseName: course.name, creditHours: course.creditHours, courseType: course.courseType });

before(async () => {
  mockResend();
  await connectTestDb();
  await clearTestDb();
  await buildIndexes();
  world = await buildTeam5World();
  await Course.updateOne({ code: 'CSEN 201' }, { prerequisites: [world.courses['CSEN 102']._id] });
  const { courses, users } = world;
  await GraduationPlan.create({
    student: users.omar._id,
    studentId: '58-1001',
    createdBy: users.advisor._id,
    status: 'Accepted',
    submittedAt: new Date('2024-09-01'),
    submittedBy: users.advisor._id,
    decision: { decidedBy: users.coordinator._id, decidedAt: new Date('2024-09-02'), responseNote: 'Accepted' },
    terms: [
      { academicYear: '2024/2025', season: 'Winter', courses: [planned(courses['NETW 501'])] },
      { academicYear: '2026/2027', season: 'Spring', courses: [planned(courses['DMET 501']), planned(courses['CSEN 201'])] },
    ],
  });
  for (const who of ['omar', 'nour', 'laila']) ctx[who] = await contextOf(world.users[who]);
  setRetrieverForTests(async () => []);
}, VERY_SLOW);

after(async () => {
  setAgentForTests(null);
  setRetrieverForTests(null);
  mock.restoreAll();
  const result = await dropTestDb();
  if (result) console.log(`${TEST_DB_NAME} dropped (${result.method}), connected via ${result.source}`);
}, VERY_SLOW);

describe('the Living plan tools', () => {
  it('are for advising students only', () => {
    const names = (type) => toolsFor(type).map((tool) => tool.name);
    for (const name of LIVING_PLAN_TOOLS) {
      assert.ok(names('advising').includes(name), `${name} for advising students`);
      assert.ok(!names('normal').includes(name), `${name} not for normal students`);
    }
  });

  it('reads the plan off track with the options, and hands the whole response to the widget as a card', SLOW, async () => {
    const { forModel, cards } = await runLivingPlanTool('omar', 'get_living_plan');
    assert.equal(forModel.status, 'offTrack');
    const netw = forModel.issues.find((issue) => issue.courseCode === 'NETW 501');
    assert.equal(netw.reason, 'failed');
    assert.equal(netw.grade, 'FF');
    assert.ok(netw.options.some((option) => option.recommended));

    assert.equal(cards.length, 1);
    const [card] = cards;
    assert.equal(card.type, 'livingPlan');
    assert.equal(card.variant, 'current');
    // The same response the Living plan page gets from GET /plan-recovery/mine
    const page = await api().get('/api/plan-recovery/mine').set('Authorization', `Bearer ${world.tokens.omar}`);
    assert.equal(page.status, 200);
    assert.deepEqual(JSON.parse(JSON.stringify(card.recovery)), page.body.recovery);
  });

  it('explains the picks without a new card when asked with explain: true', SLOW, async () => {
    const { forModel, cards } = await runLivingPlanTool('omar', 'get_living_plan', { explain: true });
    const netw = forModel.issues.find((issue) => issue.courseCode === 'NETW 501');
    assert.ok(netw.recommendation, 'the model still gets the reasons');
    assert.ok(netw.options.length > 0);
    assert.deepEqual(cards, []);

    const other = netw.options.find((option) => !option.recommended);
    const preview = await runLivingPlanTool('omar', 'preview_living_plan_path', {
      choices: [{ courseCode: 'NETW 501', academicYear: other.academicYear, season: other.season }],
      explain: true,
    });
    assert.equal(preview.forModel.issues.find((issue) => issue.courseCode === 'NETW 501').placedIn, other.term);
    assert.deepEqual(preview.cards, []);
  });

  it('says there is no Living plan for a student without an accepted plan, with no card', SLOW, async () => {
    const { forModel, cards } = await runLivingPlanTool('nour', 'get_living_plan');
    assert.equal(forModel.livingPlan, null);
    assert.deepEqual(cards, []);
  });

  it('previews another option for one course, keeps it unsaved, and the card holds the picks to save', SLOW, async () => {
    const { forModel: current } = await runLivingPlanTool('omar', 'get_living_plan');
    const netw = current.issues.find((issue) => issue.courseCode === 'NETW 501');
    const other = netw.options.find((option) => !option.recommended);
    assert.ok(other, 'NETW 501 has more than one option');

    const { forModel, cards } = await runLivingPlanTool('omar', 'preview_living_plan_path', {
      choices: [{ courseCode: 'NETW 501', academicYear: other.academicYear, season: other.season }],
    });
    assert.equal(forModel.issues.find((issue) => issue.courseCode === 'NETW 501').placedIn, other.term);
    assert.equal(forModel.pathSaved, false);
    const [card] = cards;
    assert.equal(card.variant, 'preview');
    const picked = card.recovery.issues.find((issue) => issue.courseCode === 'NETW 501');
    assert.equal(picked.chosen, true);
    assert.equal(picked.selected.name, other.term);
    assert.equal(await PlanRecovery.countDocuments({ student: world.users.omar._id }), 0, 'nothing saved');
  });

  it('refuses bad input without calling the service: a season that does not exist, a course outside this term', SLOW, async () => {
    const wrongSeason = await runLivingPlanTool('omar', 'preview_living_plan_path', {
      choices: [{ courseCode: 'NETW 501', academicYear: '2026/2027', season: 'Autumn' }],
    });
    assert.match(wrongSeason.forModel.error, /season/);
    assert.deepEqual(wrongSeason.cards, []);

    const notThisTerm = await runLivingPlanTool('omar', 'what_if_living_plan', { courseCodes: ['DMET 501'] });
    assert.match(notThisTerm.forModel.error, /this term/);
    assert.deepEqual(notThisTerm.cards, []);
  });
});

describe('the Living plan card in the chat', () => {
  const stream = (body) =>
    api()
      .post('/api/chatbot/messages/stream')
      .set('Authorization', `Bearer ${world.tokens.omar}`)
      .set('Accept', 'application/x-ndjson')
      .send(body)
      .buffer(true)
      .parse((res, done) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => done(null, text));
      });

  it('streams the plan step, sends the card with the answer, and keeps it in the chat', SLOW, async () => {
    setAgentForTests(async (run) => {
      await runTool(
        run.tools.find((tool) => tool.name === 'get_living_plan'),
        run.ctx,
        {}
      );
      return { text: 'You can still graduate. [Why this term?](#ask "Why is NETW 501 there?")', toolCalls: ['get_living_plan'] };
    });
    const res = await stream({ message: 'I failed NETW 501, what do I do now?' });
    assert.equal(res.status, 200, res.text);
    const lines = res.body
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.ok(lines.some((line) => line.type === 'step' && line.activity === 'plan'));
    const done = lines.at(-1);
    assert.equal(done.type, 'done');
    assert.match(done.reply, /\[Why this term\?\]\(#ask "Why is NETW 501 there\?"\)/);
    assert.equal(done.cards.length, 1);
    assert.equal(done.cards[0].type, 'livingPlan');
    assert.equal(done.cards[0].recovery.status, 'offTrack');

    const saved = await api().get(`/api/chatbot/chats/${done.chatId}`).set('Authorization', `Bearer ${world.tokens.omar}`);
    assert.equal(saved.status, 200);
    const [question, answer] = saved.body.messages;
    assert.deepEqual(question.cards, []);
    assert.deepEqual(answer.cards, done.cards);
  });

  it('drops the cards when a guard answered instead of the model', SLOW, async () => {
    setAgentForTests(async (run) => {
      await runTool(
        run.tools.find((tool) => tool.name === 'get_living_plan'),
        run.ctx,
        {}
      );
      return { text: 'Sorry, I can only help with Advisely.', toolCalls: ['get_living_plan'], guardrail: 'answer' };
    });
    const res = await stream({ message: 'Show my plan' });
    const done = JSON.parse(res.body.trim().split('\n').at(-1));
    assert.deepEqual(done.cards, []);
  });
});
