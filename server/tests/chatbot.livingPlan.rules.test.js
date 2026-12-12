// Unit tests for the chatbot's Living plan and rich-answer rules (no database, no model): the short
// view of the plan the model reads, the cards an answer keeps, the clickable "ask" links, and the
// answer guard letting charts and Mermaid diagrams through while still refusing code.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ASK_LENGTH,
  MAX_CARDS,
  dedupeCards,
  drawingBlocks,
  extractLinks,
  livingPlanForModel,
  looksLikeCode,
  pagesFor,
  toolResultText,
} from '../src/modules/chatbot/chatbot.rules.js';
import { SITE_PAGES, linkablePages } from '../src/modules/chatbot/knowledge/sitePages.js';
import { buildSystemPrompt } from '../src/modules/chatbot/agent/systemPrompt.js';
import { CARD, withCard } from '../src/modules/chatbot/tools/common.js';
import { withCards } from '../src/modules/chatbot/tools/index.js';
import { planRecovery } from '../src/modules/plan_recovery/plan_recovery.rules.js';
import { planHourTerms, planPlaces } from '../src/modules/graduation_plans/graduation_plans.rules.js';

// The Living plan rules' own fixture (tests/plan_recovery.rules.test.js), shortened: CSEN 601 was
// failed in Spring 2025/2026, and CSEN 702 (planned for Winter 2026/2027) needs it
const course = (code, extra = {}) => ({
  code,
  name: `${code} name`,
  creditHours: 4,
  courseType: 'core',
  offeringSeasons: ['Winter', 'Spring', 'Summer'],
  prerequisites: [],
  recommendedSemester: null,
  ...extra,
});
const CURRICULUM = [
  course('CSEN 601', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 6 }),
  course('CSEN 602', { offeringSeasons: ['Spring', 'Summer'], recommendedSemester: 6 }),
  course('CSEN 701', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 7 }),
  course('CSEN 702', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 7, prerequisites: [{ code: 'CSEN 601' }] }),
  course('BACH 800', { offeringSeasons: ['Winter', 'Spring'], creditHours: 8, recommendedSemester: 8 }),
  course('CSEN 901', { offeringSeasons: ['Winter', 'Summer'], recommendedSemester: 9 }),
];
const byCode = new Map(CURRICULUM.map((c) => [c.code, c]));
const planned = (...codes) =>
  codes.map((code) => ({ courseCode: code, courseName: `${code} name`, creditHours: byCode.get(code).creditHours, courseType: 'core' }));
const CURRENT = { academicYear: '2026/2027', season: 'Winter' };
const PLACES = planPlaces({ current: CURRENT, currentSemester: 7 });

function recoveryWith(overrides = {}) {
  const result = planRecovery({
    planTerms: [
      { academicYear: '2025/2026', season: 'Spring', courses: planned('CSEN 601', 'CSEN 602') },
      { academicYear: '2026/2027', season: 'Winter', courses: planned('CSEN 701', 'CSEN 702') },
      { academicYear: '2026/2027', season: 'Spring', courses: planned('BACH 800') },
      { academicYear: '2027/2028', season: 'Winter', courses: planned('CSEN 901') },
    ],
    current: CURRENT,
    currentSemester: 7,
    places: PLACES,
    hourLimits: planHourTerms(PLACES).map((t) => ({ name: t.name, places: t.places, semester: t.semester, maxHours: 24 })),
    allowanceBySemester: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [7 + i, 24])),
    curriculum: CURRICULUM,
    passedCodes: ['CSEN 602'],
    currentCodes: [],
    failedAttempts: [{ courseCode: 'CSEN 601', grade: 'F' }],
    ...overrides,
  });
  // As plan_recovery.service's toRecoveryResponse shapes it
  return {
    status: result.onTrack ? 'onTrack' : 'offTrack',
    currentTerm: { ...CURRENT, name: 'Winter 2026/2027' },
    issues: result.issues,
    original: result.original,
    projected: result.projected,
    prerequisites: result.prerequisites,
    savedAt: null,
    acknowledgedAt: null,
    canChoose: !result.onTrack,
  };
}

describe('the Living plan the model reads', () => {
  it('gives each affected course with its options and the recommended one, and both graduation terms', () => {
    const recovery = recoveryWith();
    const view = livingPlanForModel(recovery);
    assert.equal(view.status, 'offTrack');
    assert.equal(view.currentTerm, 'Winter 2026/2027');

    const csen601 = view.issues.find((issue) => issue.courseCode === 'CSEN 601');
    assert.equal(csen601.reason, 'failed');
    assert.equal(csen601.grade, 'F');
    assert.equal(csen601.plannedTerm, 'Spring 2025/2026');
    assert.equal(csen601.pickedBy, 'recommended');
    assert.ok(csen601.options.length > 0);
    assert.equal(csen601.options.filter((option) => option.recommended).length, 1);
    // The current pick is the recommended option's term, and every option can be sent back as a choice
    assert.equal(csen601.placedIn, csen601.options.find((option) => option.recommended).term);
    for (const option of csen601.options) {
      assert.match(option.academicYear, /^\d{4}\/\d{4}$/);
      assert.ok(['Winter', 'Spring', 'Summer Round 1', 'Summer Round 2'].includes(option.season));
    }

    assert.equal(view.acceptedPlan.lastSemester, recovery.original.lastSemester);
    assert.equal(view.newPath.lastSemester, recovery.projected.lastSemester);
    assert.equal(typeof view.newPath.graduationTerm, 'string');
    assert.equal(view.pathSaved, false);
  });

  it('stays small: no term grid, and well under the tool result limit', () => {
    const recovery = recoveryWith();
    const text = toolResultText(livingPlanForModel(recovery));
    assert.ok(text.length < JSON.stringify(recovery).length / 2, `the view is ${text.length} characters`);
    assert.doesNotMatch(text, /"terms"/);
  });

  it('says there is no Living plan without an accepted plan, and on track when nothing went off plan', () => {
    assert.deepEqual(Object.keys(livingPlanForModel(null)), ['livingPlan', 'note']);
    const onTrack = livingPlanForModel(recoveryWith({ passedCodes: ['CSEN 601', 'CSEN 602'], failedAttempts: [] }));
    assert.equal(onTrack.status, 'onTrack');
    assert.deepEqual(onTrack.issues, []);
  });
});

describe('cards', () => {
  it('reach the widget but never the model', async () => {
    const recovery = recoveryWith();
    const card = { type: 'livingPlan', variant: 'current', recovery };
    const result = withCard(livingPlanForModel(recovery), card);
    assert.equal(result[CARD], card);
    // What the model reads (runTool) has no trace of the card
    assert.doesNotMatch(toolResultText(result), /livingPlan"|"variant"/);

    const cards = [];
    const [tool] = withCards([{ name: 'get_living_plan', run: async () => result }], cards);
    await tool.run({}, {});
    assert.deepEqual(cards, [card]);
  });

  it('keeps the last card of each kind, in order, at most MAX_CARDS', () => {
    const card = (variant, n) => ({ type: 'livingPlan', variant, n });
    assert.deepEqual(
      dedupeCards([card('current', 1), card('preview', 2), card('current', 3)]).map((c) => c.n),
      [2, 3]
    );
    const many = ['a', 'b', 'c', 'd', 'e'].map((variant, n) => card(variant, n));
    assert.equal(dedupeCards(many).length, MAX_CARDS);
    assert.deepEqual(dedupeCards(many).map((c) => c.n), [2, 3, 4]);
  });
});

describe('clickable questions in answers', () => {
  const advisingLinks = linkablePages(pagesFor(SITE_PAGES, 'advising'));

  it('keeps ask links in the text next to page links, which still become buttons', () => {
    const text =
      '| Course | Term |\n|---|---|\n| [CSEN 702](#ask "Why is CSEN 702 in Summer?") | Summer |\n\nSee [My requests](/my-requests) or [ask more](#ask).';
    const { reply, links } = extractLinks(text, advisingLinks);
    assert.match(reply, /\[CSEN 702\]\(#ask "Why is CSEN 702 in Summer\?"\)/);
    assert.match(reply, /\[ask more\]\(#ask\)/);
    assert.match(reply, /See My requests or/);
    assert.deepEqual(links, [{ label: 'My requests', to: '/my-requests' }]);
  });

  it('cuts a long question and drops a title that only repeats the label', () => {
    const long = 'x'.repeat(MAX_ASK_LENGTH + 50);
    const { reply } = extractLinks(`[More](#ask "${long}") [Why](#ask "Why")`);
    assert.equal(reply, `[More](#ask "${'x'.repeat(MAX_ASK_LENGTH)}") [Why](#ask)`);
  });
});

describe('charts and diagrams in answers', () => {
  const chart = '```chart\n{\n  "type": "bar",\n  "labels": ["2024/2025"],\n  "series": [{ "name": "GPA", "values": [1.7] }]\n}\n```';
  const mermaid = '```mermaid\ngraph LR\n  A[Winter 2026] --> B[Summer 2027]\n  %% ask B: Why Summer 2027?\n```';

  it('lets a chart and a Mermaid diagram through, and reads them as drawings', () => {
    assert.equal(looksLikeCode(`Your GPA:\n\n${chart}`), false);
    assert.equal(looksLikeCode(`Your path:\n\n${mermaid}`), false);
    assert.deepEqual(
      drawingBlocks(`${chart}\n\n${mermaid}`).map((block) => block.language),
      ['chart', 'mermaid']
    );
  });

  it('still refuses code blocks, unlabelled fences and Mermaid that runs scripts or opens links', () => {
    assert.equal(looksLikeCode(`${chart}\n\n\`\`\`js\nconsole.log(1)\n\`\`\``), true);
    assert.equal(looksLikeCode('Here:\n```\nanything\n```'), true);
    assert.equal(looksLikeCode('```mermaid\ngraph LR\n  A --> B\n  click A callback\n```'), true);
    assert.equal(looksLikeCode('```mermaid\ngraph LR\n  A --> B\n  click A href "https://evil.example"\n```'), true);
    assert.equal(looksLikeCode('def reverse(s):\n    return s[::-1]\nprint(reverse("ab"))'), true);
  });
});

describe('the prompt', () => {
  const profile = (studentType) => ({ studentType, academicStanding: 'good_standing', currentSemester: 7 });

  it('tells an advising student how to use the Living plan, and a normal student nothing of it', () => {
    const advising = buildSystemPrompt({ profile: profile('advising'), pages: pagesFor(SITE_PAGES, 'advising') });
    const normal = buildSystemPrompt({ profile: profile('normal'), pages: pagesFor(SITE_PAGES, 'normal') });
    assert.match(advising, /get_living_plan/);
    assert.doesNotMatch(normal, /get_living_plan/);
    for (const prompt of [advising, normal]) {
      assert.match(prompt, /```chart/);
      assert.match(prompt, /```mermaid/);
      assert.match(prompt, /#ask/);
    }
  });
});
