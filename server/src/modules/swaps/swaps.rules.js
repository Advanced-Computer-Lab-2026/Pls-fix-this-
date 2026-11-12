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
