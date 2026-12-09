// Double swap (extra feature): finding every direct and two-step path, and checking a two-step one
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { afterFirstStep, findSwapPaths, doubleSwapProblem } from '../src/modules/swaps/swaps.rules.js';

// Groups: T1 (mine), T2, T3, T4, all with exactly my courses; X is a group with other courses
const me = { studentId: 'me', termId: 'term', currentGroupId: 'T1', eligibleGroupIds: ['T2', 'T3', 'T4'] };
const request = (id, student, from, wants, extra = {}) => ({
  _id: id, student, termId: 'term', currentGroupId: from, desiredGroupIds: wants, status: 'Open', ...extra,
});
// where each requester is now: Processed in the group they asked from
const processedIn = (requests) =>
  new Map(requests.map((r) => [r.student, { status: 'Processed', tutorialGroupId: r.currentGroupId }]));
const route = (path) => `${path.kind}: ${path.steps.map((s) => s.toGroupId).join(' -> ')}`;

describe('afterFirstStep: where the student is after the first step', () => {
  it('is in the first requester’s group, and their old group becomes one they can swap to', () => {
    const there = afterFirstStep(me, request('a', 'A', 'T2', ['T1']));
    assert.equal(there.currentGroupId, 'T2');
    assert.deepEqual(there.eligibleGroupIds.sort(), ['T1', 'T3', 'T4']);
  });
});

describe('findSwapPaths: every direct and double path', () => {
  it('finds the direct swap and the two-step one (T1 -> T2 -> T4)', () => {
    const requests = [
      request('a', 'A', 'T2', ['T1']), // A in T2 wants my T1: direct to T2
      request('b', 'B', 'T4', ['T2']), // B in T4 wants T2: after A, on to T4
    ];
    const paths = findSwapPaths(me, requests, processedIn(requests)).map(route);
    assert.deepEqual(paths, ['direct: T2', 'double: T2 -> T4']);
  });

  it('lists every path, also several ways to the same group', () => {
    const requests = [
      request('a', 'A', 'T2', ['T1']),
      request('c', 'C', 'T3', ['T1']),
      request('b', 'B', 'T4', ['T2', 'T3']), // T4 can be reached through T2 or through T3
    ];
    const paths = findSwapPaths(me, requests, processedIn(requests)).map(route).sort();
    assert.deepEqual(paths, ['direct: T2', 'direct: T3', 'double: T2 -> T4', 'double: T3 -> T4']);
  });

  it('never ends back in my own group', () => {
    const requests = [
      request('a', 'A', 'T2', ['T1']),
      request('d', 'D', 'T1', ['T2']), // someone else in my group T1 who wants T2
    ];
    assert.deepEqual(findSwapPaths(me, requests, processedIn(requests)).map(route), ['direct: T2']);
  });

  it('leaves out my own request, groups with other courses, and requesters no longer in their group', () => {
    const requests = [
      request('a', 'A', 'T2', ['T1']),
      request('mine', 'me', 'T1', ['T3']),           // my own request
      request('x', 'X', 'OTHER', ['T1']),            // a group without exactly my courses
      request('b', 'B', 'T4', ['T2']),
    ];
    const requesters = processedIn(requests);
    requesters.set('B', { status: 'Processed', tutorialGroupId: 'T3' }); // B moved meanwhile
    assert.deepEqual(findSwapPaths(me, requests, requesters).map(route), ['direct: T2']);
  });

  it('finds nothing when no one wants my group', () => {
    const requests = [request('b', 'B', 'T4', ['T2'])];
    assert.deepEqual(findSwapPaths(me, requests, processedIn(requests)), []);
  });
});

describe('doubleSwapProblem: checking a two-step path right before it is made', () => {
  const a = request('a', 'A', 'T2', ['T1']);
  const b = request('b', 'B', 'T4', ['T2']);
  const inGroup = (group) => ({ status: 'Processed', tutorialGroupId: group });

  it('accepts a valid path', () => {
    assert.equal(doubleSwapProblem(a, b, me, inGroup('T2'), inGroup('T4')), null);
  });

  it('is 404 for a request the student may not see, or that is missing', () => {
    assert.equal(doubleSwapProblem(null, b, me, undefined, inGroup('T4')).status, 404);
    assert.equal(doubleSwapProblem(a, request('z', 'Z', 'T4', ['T3']), me, inGroup('T2'), inGroup('T4')).status, 404);
  });

  it('is 400 for a path back into my own group', () => {
    const back = request('d', 'D', 'T1', ['T2']);
    assert.deepEqual(doubleSwapProblem(a, back, me, inGroup('T2'), inGroup('T1')), { status: 400, message: 'This path ends back in your own group' });
  });

  it('is 409 once a step is no longer possible', () => {
    assert.equal(doubleSwapProblem(a, { ...b, status: 'Completed' }, me, inGroup('T2'), inGroup('T4')).status, 409);
    assert.equal(doubleSwapProblem(a, b, me, inGroup('T2'), inGroup('T3')).status, 409); // B moved
  });
});
