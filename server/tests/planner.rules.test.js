import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSemesterLoad, classesInWeek, dateChunks, kindOf, levelOf, personalItem, semesterLoadForModel, weekOf,
} from '../src/modules/planner/planner.rules.js';

// Teaching starts on Saturday 2026-09-19 and ends Thursday 2026-10-15 (4 weeks); the term ends 2026-10-31
const teaching = { start: '2026-09-19', end: '2026-10-15' };
const slots = [
  { day: 'Sat', startTime: '08:15' },
  { day: 'Sat', startTime: '10:00' },
  { day: 'Mon', startTime: '11:45' },
];

test('cuts a long range into pieces Google accepts', () => {
  assert.deepEqual(dateChunks('2026-09-01', '2026-10-15', 31), [
    { from: '2026-09-01', to: '2026-10-01' },
    { from: '2026-10-02', to: '2026-10-15' },
  ]);
});

test('counts weeks from the first teaching day', () => {
  assert.equal(weekOf(teaching.start, '2026-09-18'), null);
  assert.equal(weekOf(teaching.start, '2026-09-19'), 1);
  assert.equal(weekOf(teaching.start, '2026-09-25'), 1);
  assert.equal(weekOf(teaching.start, '2026-09-26'), 2);
});

test('reads what an event is from its title', () => {
  assert.equal(kindOf('CSEN 701 Quiz 2'), 'quiz');
  assert.equal(kindOf('DB project milestone'), 'project');
  assert.equal(kindOf('Sheet 3 due'), 'deadline');
  assert.equal(kindOf('MATH 401 midterm'), 'midterm');
  assert.equal(kindOf('Dentist'), 'event');
});

test('gives each week a level by its points', () => {
  assert.equal(levelOf(10), 'light');
  assert.equal(levelOf(18), 'moderate');
  assert.equal(levelOf(28), 'high');
  assert.equal(levelOf(40), 'peak');
});

test('keeps a quiz at its real start and end time', () => {
  const item = personalItem({ title: 'CSEN 701 quiz', start: '2026-09-29T10:00', end: '2026-09-29T10:45', allDay: false });
  assert.deepEqual(item, {
    title: 'CSEN 701 quiz', kind: 'quiz', source: 'personal', date: '2026-09-29', startTime: '10:00', endTime: '10:45', points: 3,
  });
});

test("never counts a class twice: the weekly classes the website syncs to Google are skipped", () => {
  assert.equal(personalItem({ title: 'CSEN 701 Lecture', start: '2026-09-19T08:15', end: '2026-09-19T09:45', gucClass: true }), null);
});

test('never counts an exam twice: a copy of an official exam in Google is skipped', () => {
  const exams = [{ courseCode: 'CSEN 701', date: '2026-10-10', label: 'Midterm', kind: 'midterm' }];
  assert.equal(personalItem({ title: 'CSEN701 Midterm', start: '2026-10-10T09:00', end: '2026-10-10T11:00' }, exams), null);
  assert.ok(personalItem({ title: 'MATH 401 Midterm', start: '2026-10-10T13:00', end: '2026-10-10T15:00' }, exams));
});

test('counts the weekly classes only on teaching days', () => {
  assert.equal(classesInWeek(slots, '2026-09-19', teaching), 3);
  // the week of 2026-10-10: Sat 10 and Mon 12 are teaching days
  assert.equal(classesInWeek(slots, '2026-10-10', teaching), 3);
  // after teaching ends, no classes
  assert.equal(classesInWeek(slots, '2026-10-17', teaching), 0);
});

test('builds the weeks with official and personal points, the busiest week and the current one', () => {
  const load = buildSemesterLoad({
    teaching,
    termEnd: '2026-10-31',
    today: '2026-09-28',
    slots,
    exams: [{ courseCode: 'CSEN 701', label: 'Final', kind: 'final', date: '2026-10-20', startTime: '09:00', endTime: '12:00' }],
    events: [
      { title: 'CSEN 701 quiz', start: '2026-09-29T10:00', end: '2026-09-29T10:45' },
      { title: 'CSEN 701 Lecture', start: '2026-09-19T08:15', end: '2026-09-19T09:45', gucClass: true },
      { title: 'CSEN 701 Final', start: '2026-10-20T09:00', end: '2026-10-20T12:00' },
    ],
  });

  // teaching is 4 weeks, but the final on 2026-10-20 adds a 5th
  assert.equal(load.weeks.length, 5);
  assert.deepEqual(load.weeks.map((week) => [week.official, week.personal]), [[3, 0], [3, 3], [3, 0], [3, 0], [8, 0]]);
  assert.equal(load.currentWeek, 2);
  assert.equal(load.peakWeek, 5);
  assert.deepEqual(load.weeks[4].items.map((item) => item.title), ['CSEN 701 Final']);
  assert.equal(load.weeks[1].items[0].startTime, '10:00');

  const forModel = semesterLoadForModel({ term: { name: 'Winter 2026' }, today: '2026-09-28', ...load });
  assert.deepEqual(forModel.weeks[1].points, { official: 3, personal: 3, total: 6 });
  assert.equal(forModel.weeks[1].items[0].points, undefined);
});

test('an answer shown with the planner card keeps no chart of its own (the card is the chart)', async () => {
  const { withoutDuplicateCharts } = await import('../src/modules/chatbot/chatbot.rules.js');
  const reply = 'Week 14 is your busiest.\n\n```chart\n{"type":"bar","labels":["1"],"series":[{"name":"Load","values":[14]}]}\n```\n\nWeek 4 is light.';
  assert.equal(withoutDuplicateCharts(reply, [{ type: 'semesterLoad' }]), 'Week 14 is your busiest.\n\nWeek 4 is light.');
  // other answers keep their charts
  assert.equal(withoutDuplicateCharts(reply, [{ type: 'livingPlan' }]), reply);
});
