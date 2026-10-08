// Unit tests for the scheduling-preferences rules that check preferred groups (req 57, no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findUnknownGroups } from '../src/modules/schedule-preferences/schedule-preferences.rules.js';

const prefer = (...groups) => groups.map((group, i) => ({ group, priority: i + 1 }));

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
