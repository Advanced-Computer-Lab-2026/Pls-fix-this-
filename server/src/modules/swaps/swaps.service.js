// Service: loads data, applies the rules, throws errors (whole-schedule swaps, reqs 35-39)
import mongoose from 'mongoose';
import { SwapRequest } from './swaps.model.js';
import {
  desiredGroupProblems, canWithdrawSwap, canCompleteSwap, canSeeSwapRequest, completeSwapProblem, ownRequestAction,
  AUTO_CLOSE_REASON, swapOpenedNotification, swapCompletedNotification,
  findSwapPaths, doubleSwapProblem, afterFirstStep, doubleSwapNotification,
} from './swaps.rules.js';
// Other modules are used only through their services (guide convention 2)
import {
  getSwapProfile, getGroupTimetables, findStudentGroups, exchangeStudentGroups, getScheduleView,
  findProcessedStudentsInGroups,
} from '../schedules/schedules.service.js';
import { notifyStudent, notifyStudents } from '../notifications/notifications.service.js';
import { getTermById, assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { isBeforeDeadline } from '../academicTerms/academicTerms.rules.js';
import { findUserById } from '../users/users.service.js';
import { AppError, NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';

// Only normal students swap groups (advising students have custom schedules)
async function assertNormalStudent(userId) {
  const account = await findUserById(userId);
  if (account?.studentType !== 'normal') throw new ForbiddenError('Only normal students can swap groups');
}

// Open requests of a term become Expired once its swap deadline has passed. There is no job runner,
// so this runs before swap requests are read or changed; Team 2's status list then sees 'Expired' too.
async function expireOverdue(termIds) {
  for (const termId of new Set(termIds.map(String))) {
    const term = await getTermById(termId);
    if (!isBeforeDeadline(term, 'swap')) {
      await SwapRequest.updateMany({ termId, status: 'Open' }, { status: 'Expired', expiredAt: new Date() });
    }
  }
}

// A group as the student sees it: label + full weekly timetable (or just the id if it no longer exists)
function groupView(timetables, id) {
  const timetable = timetables.get(String(id));
  if (!timetable) return { tutorialGroupId: id, group: null, removed: true };
  const { tutorialGroupId, group, slots, week, daysOff } = timetable;
  return { tutorialGroupId, group, slots, week, daysOff };
}

// The timetables of every group the requests mention, in one lookup
function timetablesFor(requests) {
  const ids = requests.flatMap((request) => [request.currentGroupId, ...request.desiredGroupIds]);
  return getGroupTimetables([...new Set(ids.map(String))]);
}

// A request as its owner sees it, with its groups' details
function toMyRequest(request, timetables) {
  return {
    requestId: request._id,
    termId: request.termId,
    status: request.status,
    currentGroup: groupView(timetables, request.currentGroupId),
    desiredGroups: request.desiredGroupIds.map((id) => groupView(timetables, id)),
    createdAt: request.createdAt,
    completedAt: request.completedAt ?? null,
    withdrawnAt: request.withdrawnAt ?? null,
    expiredAt: request.expiredAt ?? null,
    closedReason: request.closedReason ?? null, // req 37: closed for them when they completed another swap
  };
}

// req 35 — a normal student submits a whole-schedule swap request before the swap deadline.
// Their current group and schedule come from the processed record (they cannot edit them);
// they only pick one or more desired groups, and may have only one open request.
export async function submitSwapRequest(user, { desiredGroupIds }) {
  // 1. only normal students (403), with a processed schedule that has a group (404)
  await assertNormalStudent(user.id);
  const profile = await getSwapProfile(user.id);
  if (!profile) throw new NotFoundError('You need a processed schedule with a group before you can request a swap');

  // 2. before the swap deadline (403); requests left open past it are marked Expired first
  await expireOverdue([profile.termId]);
  await assertBeforeDeadline(profile.termId, 'swap');

  // 3. only one open request at a time (409)
  if (await SwapRequest.exists({ student: user.id, termId: profile.termId, status: 'Open' })) {
    throw new ConflictError('You already have an open swap request; withdraw it before making a new one');
  }

  // 4. every desired group must be one they may swap into: same term, exactly their courses (400)
  const problems = desiredGroupProblems(
    desiredGroupIds,
    profile.eligibleGroups.map((group) => group.tutorialGroupId),
    profile.currentGroupId
  );
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 5. save; the current group is taken from the processed schedule, never from the request body
  let request;
  try {
    request = await SwapRequest.create({
      student: user.id,
      termId: profile.termId,
      currentGroupId: profile.currentGroupId,
      desiredGroupIds,
    });
  } catch (err) {
    // two submissions at the same moment: the one-open-request index stops the second
    if (err.code === 11000) throw new ConflictError('You already have an open swap request');
    throw err;
  }
  // 6. tell the students who could complete it (req 117): everyone processed in a desired group.
  //    The desired groups have exactly the requester's courses, so the requester's group has theirs.
  const candidates = await findProcessedStudentsInGroups(profile.termId, desiredGroupIds);
  await notifyStudents(
    candidates.filter((id) => String(id) !== String(user.id)),
    'swap_opened',
    swapOpenedNotification(profile.currentGroup)
  );

  return toMyRequest(request.toObject(), await timetablesFor([request]));
}

// req 38 — my submitted and completed swap requests, newest first, with their group details
// (current group and desired groups, each with its weekly timetable) and statuses
// (Open, Completed, Withdrawn, Expired)
export async function listMySwapRequests(user) {
  await assertNormalStudent(user.id);

  // open requests whose swap deadline has passed are shown (and saved) as Expired
  const openTerms = await SwapRequest.distinct('termId', { student: user.id, status: 'Open' });
  await expireOverdue(openTerms);

  const requests = await SwapRequest.find({ student: user.id }).sort({ createdAt: -1 }).lean();
  const timetables = await timetablesFor(requests);
  return { requests: requests.map((request) => toMyRequest(request, timetables)) };
}

// req 39 — withdraw my own open request (a completed, withdrawn or expired one cannot be).
// After the swap deadline an open request has already expired, so it can't be withdrawn either.
export async function withdrawSwapRequest(user, requestId) {
  await assertNormalStudent(user.id);

  // 1. only my own request; someone else's looks the same as one that doesn't exist (404)
  const request = await SwapRequest.findOne({ _id: requestId, student: user.id }).lean();
  if (!request) throw new NotFoundError('Swap request not found');

  // 2. mark it Expired first if the deadline has passed, then it must still be Open (409)
  await expireOverdue([request.termId]);
  const current = await SwapRequest.findById(requestId).lean();
  if (!canWithdrawSwap(current)) {
    throw new ConflictError(`Only an open request can be withdrawn; this one is ${current.status}`);
  }

  // 3. save only if it is still Open at this moment (another student may be completing it, req 37)
  const { modifiedCount } = await SwapRequest.updateOne(
    { _id: requestId, student: user.id, status: 'Open' },
    { status: 'Withdrawn', withdrawnAt: new Date() }
  );
  if (!modifiedCount) throw new ConflictError('The request was completed or changed meanwhile; reload your requests');

  // 4. the withdrawn request, as req 38 shows it
  const updated = await SwapRequest.findById(requestId).lean();
  return toMyRequest(updated, await timetablesFor([updated]));
}

// req 37 — complete another student's open swap request: the two students exchange their whole group
// (lecture group, tutorial group and every lecture, tutorial and lab slot). Everything is checked
// again at this moment, and the swap is made in one transaction: only the first valid completion
// succeeds, and if anything fails nothing changes. Courses, seat counts, status and version stay the
// same. The requester's identity is never returned.
// confirm: true closes the student's own open request when it asked for other groups (see step 4).
export async function completeSwapRequest(user, requestId, { confirm = false } = {}) {
  // 1. only normal students (403), with a processed schedule that has a group (404 otherwise: there
  //    is nothing they could complete)
  await assertNormalStudent(user.id);
  const profile = await getSwapProfile(user.id);
  if (!profile) throw new NotFoundError('Swap request not found');

  // 2. the request, if this student may see it (404 so its existence isn't leaked)
  const found = await SwapRequest.findById(requestId).lean();
  const viewer = {
    studentId: user.id,
    termId: profile.termId,
    currentGroupId: profile.currentGroupId,
    eligibleGroupIds: profile.eligibleGroups.map((group) => group.tutorialGroupId),
  };
  if (!canSeeSwapRequest(found, viewer)) throw new NotFoundError('Swap request not found');

  // 3. before the swap deadline (403; open requests past it are marked Expired first), still Open,
  //    and the requester still Processed in that group (409)
  await expireOverdue([found.termId]);
  await assertBeforeDeadline(found.termId, 'swap');
  const request = await SwapRequest.findById(requestId).lean();
  const requester = (await findStudentGroups([request.student], request.termId)).get(String(request.student));
  const problem = completeSwapProblem(request, viewer, requester);
  if (problem) throw new AppError(problem.status, problem.message);

  // 4. the student's own open request: closed with the swap, or confirmed first (409)
  const own = await SwapRequest.findOne({ student: user.id, termId: request.termId, status: 'Open' }).lean();
  const action = ownRequestAction(own, request.currentGroupId, confirm);
  if (action === 'confirm') {
    throw new ConflictError('Completing this swap will close your own open swap request. Send confirm: true to go ahead');
  }

  // 5. the swap, all or nothing
  const now = new Date();
  await mongoose.connection.transaction(async (session) => {
    // only the first completion: the request must still be Open at this moment
    const completed = await SwapRequest.updateOne(
      { _id: request._id, status: 'Open' },
      { $set: { status: 'Completed', completedBy: user.id, completedAt: now, completedFromGroupId: profile.currentGroupId } },
      { session }
    );
    if (!completed.modifiedCount) throw new ConflictError('This swap request was just completed or closed by someone else');

    // close the student's own request (kept, so it still shows in req 38)
    if (action === 'close') {
      const closed = await SwapRequest.updateOne(
        { _id: own._id, status: 'Open' },
        { $set: { status: 'Withdrawn', withdrawnAt: now, closedReason: AUTO_CLOSE_REASON } },
        { session }
      );
      if (!closed.modifiedCount) throw new ConflictError('Your own swap request changed meanwhile; reload and try again');
    }

    // exchange the two groups and all their slots (Team 4's schedules)
    await exchangeStudentGroups(
      request.termId,
      { studentId: request.student, groupId: request.currentGroupId },
      { studentId: user.id, groupId: profile.currentGroupId },
      { session }
    );
  });

  // 6. the student's new group and full weekly schedule (nothing about the requester)
  const schedule = await getScheduleView(user.id, request.termId, user);

  // 7. tell both students, without naming the other one (req 117)
  await notifyStudent(request.student, 'swap_completed',
    swapCompletedNotification('requester', { newGroup: profile.currentGroup }));
  await notifyStudent(user.id, 'swap_completed',
    swapCompletedNotification('completer', { newGroup: schedule.group, ownRequestClosed: action === 'close' }));

  return {
    message: 'Swap completed',
    requestId: request._id,
    previousGroup: profile.currentGroup,
    ownRequestClosed: action === 'close',
    schedule,
  };
}

// req 36 — open requests I can complete: my current group is one the requester wants, their group has
// exactly my courses (same term), and both schedules are processed. Shows the requester's current group
// with its complete schedule and their desired groups, but never who the requester is.
export async function listOpenSwapRequests(user) {
  await assertNormalStudent(user.id);
  const profile = await getSwapProfile(user.id);
  if (!profile) return { currentGroup: null, requests: [] }; // no processed schedule: nothing to complete

  await expireOverdue([profile.termId]);
  const viewer = {
    studentId: user.id,
    termId: profile.termId,
    currentGroupId: profile.currentGroupId,
    eligibleGroupIds: profile.eligibleGroups.map((group) => group.tutorialGroupId),
  };

  // 1. open requests of my term that want my group (not mine)
  const candidates = await SwapRequest.find({
    termId: profile.termId,
    status: 'Open',
    student: { $ne: user.id },
    desiredGroupIds: profile.currentGroupId,
  }).sort({ createdAt: 1 }).lean();

  // 2. keep those the rule allows: same courses, and the requester is still processed in that group
  const requesters = await findStudentGroups(candidates.map((request) => request.student), profile.termId);
  const open = candidates.filter((request) => canCompleteSwap(request, viewer, requesters.get(String(request.student))));

  // 3. the requester's group with its complete schedule, and their desired groups (no student details)
  const timetables = await timetablesFor(open);
  return {
    currentGroup: profile.currentGroup,
    requests: open.map((request) => ({
      requestId: request._id,
      requesterGroup: groupView(timetables, request.currentGroupId),
      desiredGroups: request.desiredGroupIds.map((id) => ({
        tutorialGroupId: id,
        group: timetables.get(String(id))?.group ?? null,
        isYourGroup: String(id) === String(profile.currentGroupId),
      })),
      createdAt: request.createdAt,
    })),
  };
}

// ---------- Double swap (extra feature, on top of reqs 36-37) ----------

// Every group the student can move to now, and every way to get there: direct (one open request,
// as in req 36) or double (one request, then another from the group it moves them into). Each path
// shows its steps' groups and the final group's complete schedule; never who the requesters are.
export async function listSwapPaths(user) {
  await assertNormalStudent(user.id);
  const profile = await getSwapProfile(user.id);
  if (!profile) return { currentGroup: null, paths: [] };

  await expireOverdue([profile.termId]);
  const me = {
    studentId: user.id,
    termId: profile.termId,
    currentGroupId: profile.currentGroupId,
    eligibleGroupIds: profile.eligibleGroups.map((group) => group.tutorialGroupId),
  };

  // the term's other open requests and where their requesters are now
  const requests = await SwapRequest.find({ termId: profile.termId, status: 'Open', student: { $ne: user.id } })
    .sort({ createdAt: 1 }).lean();
  const requesters = await findStudentGroups(requests.map((request) => request.student), profile.termId);
  const paths = findSwapPaths(me, requests, requesters);

  // the groups the paths pass through, with their timetables
  const timetables = await getGroupTimetables([
    ...new Set(paths.flatMap((path) => path.steps.map((step) => String(step.toGroupId)))),
  ]);
  const label = (id) => timetables.get(String(id))?.group ?? null;
  return {
    currentGroup: profile.currentGroup,
    paths: paths
      .map((path) => ({
        kind: path.kind,
        finalGroup: groupView(timetables, path.finalGroupId),
        steps: path.steps.map((step) => ({ requestId: step.requestId, toGroupId: step.toGroupId, toGroup: label(step.toGroupId) })),
        groups: [profile.currentGroup, ...path.steps.map((step) => label(step.toGroupId))], // e.g. L1/T1 → L1/T2 → L2/T4
      }))
      .sort((a, b) => String(a.finalGroup.group).localeCompare(String(b.finalGroup.group)) || a.steps.length - b.steps.length),
  };
}

// Double swap: complete two open requests in one go — first into its requester's group X, then from
// X into the second requester's group Y. Both steps are checked again at this moment with req 37's
// rules, and made in one transaction: both happen or neither does, so the student never stays in X.
// The first requester moves into the student's group and the second into X. confirm: as in req 37,
// needed when it closes the student's own open request for other groups.
export async function completeDoubleSwap(user, { firstRequestId, secondRequestId, confirm = false }) {
  // 1. only normal students (403) with a processed schedule that has a group (404)
  await assertNormalStudent(user.id);
  const profile = await getSwapProfile(user.id);
  if (!profile) throw new NotFoundError('Swap request not found');
  const me = {
    studentId: user.id,
    termId: profile.termId,
    currentGroupId: profile.currentGroupId,
    eligibleGroupIds: profile.eligibleGroups.map((group) => group.tutorialGroupId),
  };

  // 2. before the swap deadline (403; open requests past it are marked Expired first)
  await expireOverdue([profile.termId]);
  await assertBeforeDeadline(profile.termId, 'swap');

  // 3. both requests, as they are now, and their requesters still Processed in those groups
  //    (404 if the student may not see one, 400 for a path that can't be, 409 if one is no longer possible)
  const [first, second] = await Promise.all([
    SwapRequest.findById(firstRequestId).lean(),
    SwapRequest.findById(secondRequestId).lean(),
  ]);
  const requesters = await findStudentGroups([first?.student, second?.student].filter(Boolean), profile.termId);
  const problem = doubleSwapProblem(first, second, me, requesters.get(String(first?.student)), requesters.get(String(second?.student)));
  if (problem) throw new AppError(problem.status, problem.message);

  // 4. the student's own open request: closed with the swap, or confirmed first (409) — judged by
  //    the group they end in
  const own = await SwapRequest.findOne({ student: user.id, termId: profile.termId, status: 'Open' }).lean();
  const action = ownRequestAction(own, second.currentGroupId, confirm);
  if (action === 'confirm') {
    throw new ConflictError('Completing this swap will close your own open swap request. Send confirm: true to go ahead');
  }

  // 5. both swaps, all or nothing
  const now = new Date();
  const there = afterFirstStep(me, first);
  await mongoose.connection.transaction(async (session) => {
    for (const [request, from] of [[first, me.currentGroupId], [second, there.currentGroupId]]) {
      const completed = await SwapRequest.updateOne(
        { _id: request._id, status: 'Open' },
        { $set: { status: 'Completed', completedBy: user.id, completedAt: now, completedFromGroupId: from } },
        { session }
      );
      if (!completed.modifiedCount) throw new ConflictError('One of these swap requests was just completed or closed by someone else');
    }
    if (action === 'close') {
      const closed = await SwapRequest.updateOne(
        { _id: own._id, status: 'Open' },
        { $set: { status: 'Withdrawn', withdrawnAt: now, closedReason: AUTO_CLOSE_REASON } },
        { session }
      );
      if (!closed.modifiedCount) throw new ConflictError('Your own swap request changed meanwhile; reload and try again');
    }
    // step 1: me <-> the first requester; step 2: me (now in X) <-> the second requester
    await exchangeStudentGroups(profile.termId,
      { studentId: first.student, groupId: first.currentGroupId },
      { studentId: user.id, groupId: me.currentGroupId },
      { session });
    await exchangeStudentGroups(profile.termId,
      { studentId: second.student, groupId: second.currentGroupId },
      { studentId: user.id, groupId: there.currentGroupId },
      { session });
  });

  // 6. the student's new group and full weekly schedule, and the way they came
  const schedule = await getScheduleView(user.id, profile.termId, user);
  const timetables = await getGroupTimetables([String(first.currentGroupId)]);
  const via = timetables.get(String(first.currentGroupId))?.group ?? null;
  const path = [profile.currentGroup, via, schedule.group];

  // 7. tell all three, without naming anyone (req 117): each requester as in req 37
  await notifyStudent(first.student, 'swap_completed', swapCompletedNotification('requester', { newGroup: profile.currentGroup }));
  await notifyStudent(second.student, 'swap_completed', swapCompletedNotification('requester', { newGroup: via }));
  await notifyStudent(user.id, 'swap_completed', doubleSwapNotification(path));

  return {
    message: 'Double swap completed',
    requestIds: [first._id, second._id],
    previousGroup: profile.currentGroup,
    via,
    path,
    ownRequestClosed: action === 'close',
    schedule,
  };
}
