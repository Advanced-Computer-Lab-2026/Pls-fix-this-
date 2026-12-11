// Rules: pure business functions with no database access (whole-schedule swaps, reqs 35-39)

// Team 2's workflow status reads these exact values (student_list workflowStatus.service.js)
export const SWAP_STATUSES = ['Open', 'Completed', 'Withdrawn', 'Expired'];

// req 35 — problems with the groups a student asks for; [] when they are all fine.
// eligibleGroupIds: the groups with exactly the student's courses (req 34's matching)
export function desiredGroupProblems(desiredGroupIds, eligibleGroupIds, currentGroupId) {
  const eligible = new Set(eligibleGroupIds.map(String));
  const problems = [];
  if (desiredGroupIds.some((id) => String(id) === String(currentGroupId))) {
    problems.push('You cannot ask for your own group');
  }
  const notEligible = desiredGroupIds.filter(
    (id) => String(id) !== String(currentGroupId) && !eligible.has(String(id))
  );
  if (notEligible.length) {
    problems.push(`You can only ask for groups with exactly your courses; not allowed: ${notEligible.join(', ')}`);
  }
  return problems;
}

// req 39 — only an open request can be withdrawn (a completed, withdrawn or expired one cannot)
export const canWithdrawSwap = (request) => request.status === 'Open';

// req 37 — may this student see this request at all? Not their own, the same term, it wants their
// group, and its group has exactly their courses. viewer is the same as for canCompleteSwap.
export function canSeeSwapRequest(request, viewer) {
  const same = (a, b) => String(a) === String(b);
  return Boolean(request)
    && !same(request.student, viewer.studentId)
    && same(request.termId, viewer.termId)
    && request.desiredGroupIds.some((id) => same(id, viewer.currentGroupId))
    && viewer.eligibleGroupIds.some((id) => same(id, request.currentGroupId));
}

// req 37 — why this student can't complete this request, or null when they can. Returns
// { status, message }. A request the student isn't allowed to see is 404, so its existence isn't
// leaked; one they can see that is no longer possible is 409.
// viewer and requester are the same as for canCompleteSwap.
export function completeSwapProblem(request, viewer, requester) {
  const same = (a, b) => String(a) === String(b);
  if (!canSeeSwapRequest(request, viewer)) return { status: 404, message: 'Swap request not found' };
  if (request.status !== 'Open') {
    return { status: 409, message: `This swap request is no longer open (it is ${request.status})` };
  }
  if (requester?.status !== 'Processed' || !same(requester.tutorialGroupId, request.currentGroupId)) {
    return { status: 409, message: "The requester's schedule has changed, so this swap is no longer possible" };
  }
  return null;
}

// req 37 — the reason saved on the completing student's own open request when it is closed for them
export const AUTO_CLOSE_REASON = "Closed automatically: you completed another student's swap request";

// req 37 — what happens to the completing student's own open request (they may have one, req 35):
//   'none'    they have none
//   'close'   close it: the group they move into is one they asked for, or they confirmed
//   'confirm' ask them first (409), because it closes a request for groups they won't get
export function ownRequestAction(ownRequest, requesterGroupId, confirmed) {
  if (!ownRequest) return 'none';
  if (ownRequest.desiredGroupIds.some((id) => String(id) === String(requesterGroupId))) return 'close';
  return confirmed ? 'close' : 'confirm';
}

// req 36 — may this student complete this open request?
// viewer:    { studentId, termId, currentGroupId, eligibleGroupIds } (eligible = exactly my courses)
// requester: the requester's schedule now, { status, tutorialGroupId } (or undefined)
export function canCompleteSwap(request, viewer, requester) {
  const same = (a, b) => String(a) === String(b);
  return request.status === 'Open'
    && !same(request.student, viewer.studentId)                                // not my own request
    && same(request.termId, viewer.termId)                                     // same term
    && request.desiredGroupIds.some((id) => same(id, viewer.currentGroupId))   // they want my group
    && viewer.eligibleGroupIds.some((id) => same(id, request.currentGroupId))  // exactly my courses
    && requester?.status === 'Processed'                                       // both schedules processed
    && same(requester.tutorialGroupId, request.currentGroupId);                // still in that group
}

// req 117 — the notifications of a swap. They never name the other student.
export function swapOpenedNotification(requesterGroup) {
  return {
    title: 'A swap request wants your group',
    message: `A student in group ${requesterGroup} wants to swap into your group. Open Swap groups to see their schedule and accept it before the swap deadline.`,
  };
}

export function swapCompletedNotification(role, { newGroup, ownRequestClosed = false }) {
  if (role === 'requester') {
    return {
      title: 'Your swap request was completed',
      message: `Another student accepted your swap request. You are now in group ${newGroup}.`,
    };
  }
  return {
    title: 'Swap completed',
    message: `You are now in group ${newGroup}.${ownRequestClosed ? ' Your own open swap request was closed.' : ''}`,
  };
}

// ---------- Double swap (extra feature, on top of reqs 36-37) ----------
// A double swap moves the student twice in one go: they complete one open request (into its
// requester's group X), then, from X, a second open request (into Y). Both steps follow the same
// rules as completing one request (req 37); they are only found and checked here.

// The student as they would be after the first step: in the first request's group, and able to swap
// to the groups with exactly their courses other than that one (their old group included).
// me: { studentId, termId, currentGroupId, eligibleGroupIds }
export function afterFirstStep(me, firstRequest) {
  const same = (a, b) => String(a) === String(b);
  return {
    ...me,
    currentGroupId: firstRequest.currentGroupId,
    eligibleGroupIds: [...me.eligibleGroupIds.filter((id) => !same(id, firstRequest.currentGroupId)), me.currentGroupId],
  };
}

// Every way the student can move now: direct (complete one open request, req 37) and double (one,
// then another from the group it moves them into). A double path never ends back in their own group
// and never uses the same request or requester twice.
// requests: the term's open requests; requesters: Map studentId -> { status, tutorialGroupId }
// Returns [{ kind: 'direct' | 'double', finalGroupId, steps: [{ requestId, toGroupId }] }]
export function findSwapPaths(me, requests, requesters) {
  const same = (a, b) => String(a) === String(b);
  const requesterOf = (request) => requesters.get(String(request.student));
  const step = (request) => ({ requestId: request._id, toGroupId: request.currentGroupId });

  const firsts = requests.filter((request) => canCompleteSwap(request, me, requesterOf(request)));
  const direct = firsts.map((first) => ({ kind: 'direct', finalGroupId: first.currentGroupId, steps: [step(first)] }));
  const double = firsts.flatMap((first) => {
    const there = afterFirstStep(me, first);
    return requests
      .filter((second) => !same(second._id, first._id)
        && !same(second.student, first.student)
        && !same(second.currentGroupId, me.currentGroupId)
        && canCompleteSwap(second, there, requesterOf(second)))
      .map((second) => ({ kind: 'double', finalGroupId: second.currentGroupId, steps: [step(first), step(second)] }));
  });
  return [...direct, ...double];
}

// Double swap — why this pair of requests can't be completed now, or null when it can. The same
// checks as one completion (completeSwapProblem), for each step from where the student will be.
export function doubleSwapProblem(first, second, me, firstRequester, secondRequester) {
  const same = (a, b) => String(a) === String(b);
  if (!canSeeSwapRequest(first, me)) return { status: 404, message: 'Swap request not found' };
  const there = afterFirstStep(me, first);
  if (!canSeeSwapRequest(second, there)) return { status: 404, message: 'Swap request not found' };
  if (same(second.currentGroupId, me.currentGroupId)) return { status: 400, message: 'This path ends back in your own group' };
  if (same(first.student, second.student)) return { status: 400, message: 'The two steps must be different students' };
  return completeSwapProblem(first, me, firstRequester) ?? completeSwapProblem(second, there, secondRequester);
}

// Double swap — the completing student's notification: where they ended, and the group they passed
// through (the two requesters get the usual 'requester' one, req 117).
export const doubleSwapNotification = (path) => ({
  title: 'Double swap completed',
  message: `You are now in group ${path[path.length - 1]} (through ${path[1]}).`,
});
