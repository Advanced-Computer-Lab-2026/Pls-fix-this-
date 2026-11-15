// Unit tests for completing a whole-schedule swap request (req 37; no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canSeeSwapRequest, completeSwapProblem, ownRequestAction,
} from '../src/modules/swaps/swaps.rules.js';

// B (the completing student) is in group g1; A's request is from g2 and wants g1 or g3
const viewer = { studentId: 'B', termId: 't1', currentGroupId: 'g1', eligibleGroupIds: ['g2', 'g3'] };
const request = (changes = {}) => ({
  student: 'A', termId: 't1', currentGroupId: 'g2', desiredGroupIds: ['g1', 'g3'], status: 'Open', ...changes,
});
const requester = { status: 'Processed', tutorialGroupId: 'g2' };

test('B can see and complete an open request that wants their group, with exactly their courses', () => {
  assert.equal(canSeeSwapRequest(request(), viewer), true);
  assert.equal(completeSwapProblem(request(), viewer, requester), null);
});

test('a request B may not see is 404: missing, their own, another term, not wanting their group, other courses', () => {
  for (const r of [
    null,
    request({ student: 'B' }),
    request({ termId: 't2' }),
    request({ desiredGroupIds: ['g3'] }),
    request({ currentGroupId: 'g9' }),
  ]) {
    assert.deepEqual(completeSwapProblem(r, viewer, requester), { status: 404, message: 'Swap request not found' });
  }
});

test('a visible request that is no longer open is 409, with its status', () => {
  for (const status of ['Completed', 'Withdrawn', 'Expired']) {
    const problem = completeSwapProblem(request({ status }), viewer, requester);
    assert.equal(problem.status, 409);
    assert.match(problem.message, new RegExp(`no longer open \\(it is ${status}\\)`));
  }
});

test('the requester is no longer Processed in that group: 409', () => {
  for (const r of [{ status: 'Reopened', tutorialGroupId: 'g2' }, { status: 'Processed', tutorialGroupId: 'g5' }, undefined]) {
    const problem = completeSwapProblem(request(), viewer, r);
    assert.equal(problem.status, 409);
    assert.match(problem.message, /no longer possible/);
  }
});

test('B has no open request of their own: nothing to close', () => {
  assert.equal(ownRequestAction(null, 'g2', false), 'none');
});

test('B\'s own request wanted the group they move into: it is closed without asking', () => {
  assert.equal(ownRequestAction({ desiredGroupIds: ['g2', 'g4'] }, 'g2', false), 'close');
});

test('B\'s own request wanted other groups: ask first, close once confirmed', () => {
  assert.equal(ownRequestAction({ desiredGroupIds: ['g4'] }, 'g2', false), 'confirm');
  assert.equal(ownRequestAction({ desiredGroupIds: ['g4'] }, 'g2', true), 'close');
});
