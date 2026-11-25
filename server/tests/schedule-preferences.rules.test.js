// Unit tests for the scheduling-preferences rules (req 57, no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  findPreferenceConflicts,
  findUnknownGroups,
  isCurrentTerm,
  normalizeSections,
  publishedGroups,
} from '../src/modules/schedule-preferences/schedule-preferences.rules.js';

const prefer = (...groups) => groups.map((group, i) => ({ group, priority: i + 1 }));
const days = (...list) => list.map((day, i) => ({ day, priority: i + 1 }));
const conflicts = (input) => findPreferenceConflicts(normalizeSections(input));

test('accepts groups that exist', () => {
  assert.deepEqual(findUnknownGroups(prefer(3, 5), [3, 5, 7]), []);
});

test('lists each unknown group once, in the order preferred', () => {
  assert.deepEqual(findUnknownGroups(prefer(9, 3, 2, 9), [3]), [9, 2]);
});

test('finds every group unknown when the student has no groups', () => {
  assert.deepEqual(findUnknownGroups(prefer(1), []), [1]);
});

test('has nothing to check without preferred groups', () => {
  assert.deepEqual(findUnknownGroups([], []), []);
});

test('offers only published tutorial groups, sorted by number, with their lecture group', () => {
  const lectureGroups = [
    { lectureGroupNum: 2, tutorialGroups: [{ tutorialNum: 7, status: 'Published' }] },
    {
      lectureGroupNum: 1,
      tutorialGroups: [
        { tutorialNum: 4, status: 'Draft' },
        { tutorialNum: 3, status: 'Published' },
      ],
    },
  ];
  assert.deepEqual(publishedGroups(lectureGroups), [
    { group: 3, lectureGroup: 1 },
    { group: 7, lectureGroup: 2 },
  ]);
});

test('treats only the term running on the date as current, start and end days included', () => {
  const term = { startDate: '2026-09-12T00:00:00Z', endDate: '2027-01-23T00:00:00Z' };
  assert.equal(isCurrentTerm(term, new Date('2026-10-09T00:00:00Z')), true);
  assert.equal(isCurrentTerm(term, new Date('2026-09-12T00:00:00Z')), true);
  assert.equal(isCurrentTerm(term, new Date('2027-01-23T00:00:00Z')), true);
  assert.equal(isCurrentTerm(term, new Date('2026-09-11T00:00:00Z')), false);
  assert.equal(isCurrentTerm(term, new Date('2027-01-24T00:00:00Z')), false);
});

test('lets preferred and avoided days be mixed, but not on the same day', () => {
  assert.deepEqual(conflicts({ preferredDays: days('Sunday', 'Tuesday'), avoidedDays: days('Monday') }), []);
  assert.deepEqual(conflicts({ preferredDays: days('Sunday', 'Monday'), avoidedDays: days('Monday') }), [
    'Monday is both a preferred day and an avoided day',
  ]);
});

test('lets preferred and avoided times be mixed when they do not overlap', () => {
  const input = {
    preferredTimes: [{ day: 'Sunday', fromSlot: 2, toSlot: 4, priority: 1 }],
    avoidedTimes: [{ fromSlot: 5, toSlot: 5, priority: 1 }], // the 5th period, every day
  };
  assert.deepEqual(conflicts(input), []);
});

test('refuses a period that is both preferred and avoided', () => {
  const input = {
    preferredTimes: [{ day: 'Sunday', fromSlot: 4, toSlot: 5, priority: 1 }],
    avoidedTimes: [{ fromSlot: 5, toSlot: 5, priority: 1 }],
  };
  assert.deepEqual(conflicts(input), ['Sunday period 5 is both preferred and avoided']);
});

test('lets an avoided day also be a desired day off', () => {
  assert.deepEqual(conflicts({ avoidedDays: days('Thursday'), daysOff: days('Thursday') }), []);
});

test('still refuses a preferred day that is also a desired day off', () => {
  assert.deepEqual(conflicts({ preferredDays: days('Sunday'), daysOff: days('Sunday') }), [
    'Sunday is both a preferred day and a desired day off',
  ]);
});
