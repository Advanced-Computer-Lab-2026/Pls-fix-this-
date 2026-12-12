// Service: an advisor's sick leave and the temporary cover of their advising students (Sprint 3).
//   file -> the Coordinator splits the students into groups and offers each to available advisors ->
//   the first to accept covers that group (the students' advisor until the leave ends) -> the leave
//   ends on its return date (daily job) or earlier, and the students go back to their advisor.
// Talks to other modules through their services only (advisors, users, advising, dashboard,
// notifications, email).
import mongoose from 'mongoose';
import AdvisorLeave from './advisor-leaves.model.js';
import {
  checkReturnDate, checkGroups, respondToOffer, leaveStatusOf, isDueToEnd, buildHandoverSummary, leaveMessages,
  suggestGroups, standingOf, buildReturnSummary,
} from './advisor-leaves.rules.js';
import {
  listAdvisors, setTemporaryAdvisor, restoreAdvisor, extendCover, findAdviseeIds,
} from '../advisors/service.js';
import { findUserById, findStudents, findActiveCoordinators } from '../users/users.service.js';
import { getAdvisingSummary } from '../advising/advising.service.js';
import { getStudentsWork } from '../dashboard/dashboard.service.js';
import { notifyUser, notifyStudents } from '../notifications/notifications.service.js';
import { endCoverChats, startCoverChats } from '../conversations/conversations.service.js';
import { sendNotificationEmail } from '../../shared/services/email.service.js';
import { AppError, NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';

const PERSON = 'fullName gucEmail studentId';
const sameId = (a, b) => a != null && b != null && String(a?._id ?? a) === String(b?._id ?? b);
const idOf = (value) => value?._id ?? value;

// --- Loading and the response shape --------------------------------------------------------------------

const populated = (query) =>
  query
    .populate('advisor', PERSON)
    .populate('filedBy', 'fullName role')
    .populate('groups.students', 'fullName studentId major currentSemester')
    .populate('groups.candidates', PERSON)
    .populate('groups.offers.advisor', PERSON)
    .populate('groups.coverAdvisor', PERSON);

const person = (u) => u && (u._id ? { id: u._id, fullName: u.fullName, gucEmail: u.gucEmail, ...(u.studentId && { studentId: u.studentId }) } : { id: u });

function toLeave(leave) {
  return {
    id: leave._id,
    advisor: person(leave.advisor),
    filedBy: leave.filedBy && { id: leave.filedBy._id ?? leave.filedBy, fullName: leave.filedBy.fullName, role: leave.filedBy.role },
    reason: leave.reason,
    startDate: leave.startDate,
    expectedReturn: leave.expectedReturn,
    status: leaveStatusOf(leave),
    endedAt: leave.endedAt,
    endReason: leave.endReason,
    groups: (leave.groups ?? []).map((group) => ({
      id: group._id,
      students: (group.students ?? []).map(person),
      candidates: (group.candidates ?? []).map(person),
      offers: (group.offers ?? []).map((offer) => ({ advisor: person(offer.advisor), status: offer.status, offeredAt: offer.offeredAt, respondedAt: offer.respondedAt })),
      coverAdvisor: group.coverAdvisor ? person(group.coverAdvisor) : null,
      coveredAt: group.coveredAt,
    })),
    createdAt: leave.createdAt,
  };
}

async function loadLeave(id) {
  const leave = await populated(AdvisorLeave.findById(id)).lean();
  if (!leave) throw new NotFoundError('Sick leave not found');
  return leave;
}

// --- Notifications (never undo the action: failures are logged) -------------------------------------------

async function safely(label, send) {
  try {
    return await send();
  } catch (err) {
    console.error(`Sick leave (${label}): ${err.message}`);
    return null;
  }
}
const notifyCoordinators = (content) =>
  safely('coordinators', async () => Promise.all((await findActiveCoordinators()).map((c) => notifyUser(c._id, content))));

// The cover's email: who they now cover and each student's status
function coverEmail(cover, advisor, report, until) {
  const rows = report.map((r) => `<li><strong>${r.fullName} (${r.studentId})</strong>: ${r.text.replace(/^[^.]*\.\s*/, '')}</li>`).join('');
  const { title, message } = leaveMessages.coverStarted(advisor, report.length, until);
  return {
    to: cover.gucEmail,
    subject: title,
    html: `<p>${message}</p><p>Where each student stands:</p><ul>${rows}</ul><p>Open Advisely to act for them.</p>`,
    text: `${message}\n\n${report.map((r) => `- ${r.text}`).join('\n')}`,
    tags: [{ name: 'category', value: 'advisor_cover' }],
  };
}

// --- Who is on leave, who can cover -------------------------------------------------------------------------

// Used by the advisors module (no new students for an advisor on leave) and here
export async function isAdvisorOnLeave(advisorId) {
  return Boolean(await AdvisorLeave.exists({ advisor: idOf(advisorId), endedAt: null }));
}

async function advisorsOnLeave() {
  return (await AdvisorLeave.find({ endedAt: null }).select('advisor').lean()).map((l) => String(l.advisor));
}

// Advisors who may cover: in the advising system, active, not on leave, not the advisor on leave;
// with how many students each already has, so the Coordinator can spread the load
export async function getAvailableAdvisors(leaveId) {
  const leave = await AdvisorLeave.findById(leaveId).select('advisor').lean();
  if (!leave) throw new NotFoundError('Sick leave not found');
  const away = new Set(await advisorsOnLeave());
  return (await listAdvisors())
    .filter((a) => a.accountStatus === 'active' && !away.has(String(a.id)) && !sameId(a.id, leave.advisor))
    .map((a) => ({ id: a.id, fullName: a.fullName, gucEmail: a.gucEmail, assignedStudentCount: a.assignedStudentCount }));
}

// A fair split of the students still waiting, for the Coordinator to start from (nothing is saved)
export async function getSuggestedGroups(id) {
  const leave = await AdvisorLeave.findById(id).lean();
  if (!leave) throw new NotFoundError('Sick leave not found');
  if (leave.endedAt) return [];
  const [studentIds, available] = await Promise.all([findAdviseeIds(leave.advisor), getAvailableAdvisors(id)]);
  const [students, work] = await Promise.all([findStudents({ _id: { $in: studentIds } }), getStudentsWork(studentIds)]);
  // An advisor already covering one of the groups cannot be asked for another
  const covering = leave.groups.filter((g) => g.coverAdvisor).map((g) => g.coverAdvisor);
  return suggestGroups(
    students.map((s) => ({ id: s._id, academicStanding: s.academicStanding, waitingRequests: work.get(String(s._id))?.pendingRequestTypes ?? [] })),
    available.filter((a) => !covering.some((c) => sameId(c, a.id)))
  );
}

// --- Filing ------------------------------------------------------------------------------------------------

// An advisor files their own leave; the Coordinator files one for an advisor (advisorId). No approval:
// the leave is effective at once and the Coordinators are told it needs cover.
export async function fileLeave(user, { expectedReturn, reason = '', advisorId }) {
  const forId = user.role === 'coordinator' ? advisorId : user.id;
  if (!forId) throw new AppError(400, 'Choose the advisor who is on sick leave');
  const advisor = await findUserById(forId);
  if (!advisor || advisor.role !== 'advisor') throw new NotFoundError('Advisor not found');
  if (advisor.inAdvisingSystem !== true || advisor.isActive === false) throw new AppError(400, 'Only an active advisor in the advising system can go on sick leave');
  const problems = checkReturnDate(`${expectedReturn}T00:00:00+02:00`);
  if (problems.length) throw new AppError(400, problems.join(', '));
  if (await isAdvisorOnLeave(advisor._id)) throw new ConflictError(`${advisor.fullName} is already on sick leave`);

  const leave = await AdvisorLeave.create({
    advisor: advisor._id, filedBy: user.id, reason, expectedReturn: new Date(`${expectedReturn}T00:00:00+02:00`),
  });
  await notifyCoordinators(leaveMessages.filed(advisor, leave.expectedReturn));
  return toLeave(await loadLeave(leave._id));
}

// --- Listing -----------------------------------------------------------------------------------------------

// The Coordinator's list: awaiting cover first, then covered, then ended; ?status= narrows it
export async function listLeaves({ status } = {}) {
  const leaves = (await populated(AdvisorLeave.find().sort({ createdAt: -1 })).lean()).map(toLeave);
  const order = { awaiting_cover: 0, covered: 1, ended: 2 };
  return leaves
    .filter((l) => !status || (status === 'open' ? l.status !== 'ended' : l.status === status))
    .sort((a, b) => order[a.status] - order[b.status]);
}

// One leave, with the advisor's students still waiting for cover (not in a covered group)
export async function getLeave(id) {
  const leave = await loadLeave(id);
  const waiting = leave.endedAt ? [] : await findStudents({ _id: { $in: await findAdviseeIds(idOf(leave.advisor)) } });
  return {
    ...toLeave(leave),
    studentsWaiting: waiting.map((s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentId, major: s.major, currentSemester: s.currentSemester })),
  };
}

// The advisor's own current leave (or null): read-only, with their students' status report. Once it has
// ended, `returned` sums up what changed while they were away, until they close it.
export async function getMyLeave(user) {
  const leave = await AdvisorLeave.findOne({ advisor: user.id, endedAt: null }).select('_id').lean();
  const last = leave ?? (await AdvisorLeave.findOne({ advisor: user.id }).sort({ endedAt: -1 }).select('_id').lean());
  if (!last) return { leave: null, report: [], returned: null };
  const full = await getLeave(last._id);
  if (leave) return { leave: full, report: await reportFor(leaveStudentIds(full)), returned: null };
  return { leave: full, report: [], returned: await safely('return summary', () => returnSummaryOf(user, last._id)) };
}

// null when the advisor has closed it, or when nobody covered their students
async function returnSummaryOf(user, leaveId) {
  const leave = await populated(AdvisorLeave.findById(leaveId)).lean();
  const groups = leave.groups
    .filter((g) => g.coverAdvisor && g.after?.length)
    .map((g) => ({ coverName: g.coverAdvisor.fullName, before: g.before, after: g.after }));
  if (leave.returnSeenAt || !groups.length) return null;
  // Only the students who came back and are still theirs
  const back = new Set(groups.flatMap((g) => g.after.map((s) => s.studentId)));
  const report = (await reportFor(await findAdviseeIds(user.id))).filter((r) => back.has(r.studentId));
  return buildReturnSummary({ startDate: leave.startDate, endedAt: leave.endedAt, groups }, report);
}

// The advisor has read the summary of their return: it is not shown again
export async function markReturnSeen(user, id) {
  const seen = await AdvisorLeave.findOneAndUpdate(
    { _id: id, advisor: user.id, endedAt: { $ne: null } },
    { $set: { returnSeenAt: new Date() } }
  ).lean();
  if (!seen) throw new NotFoundError('Ended sick leave not found');
  return getMyLeave(user);
}

// The offers made to an advisor: pending first, then the ones they cover now, then the rest
export async function listMyOffers(user) {
  const [found, myStudents] = await Promise.all([
    populated(AdvisorLeave.find({ 'groups.offers.advisor': user.id }).sort({ createdAt: -1 })).lean(),
    findAdviseeIds(user.id),
  ]);
  const leaves = found.map(toLeave);
  const offers = [];
  for (const leave of leaves) {
    for (const group of leave.groups) {
      const mine = group.offers.find((o) => sameId(o.advisor.id, user.id));
      if (!mine) continue;
      offers.push({
        leaveId: leave.id, groupId: group.id, advisor: leave.advisor, expectedReturn: leave.expectedReturn,
        leaveStatus: leave.status, students: group.students, myStatus: mine.status,
        coveredByMe: Boolean(group.coverAdvisor && sameId(group.coverAdvisor.id, user.id)),
        coverAdvisor: group.coverAdvisor,
        // So the advisor can see what they agree to: how many students they have now, and who else was asked
        myStudentCount: myStudents.length,
        alsoAsked: group.offers.filter((o) => !sameId(o.advisor.id, user.id) && o.status === 'pending').map((o) => o.advisor.fullName),
      });
    }
  }
  const rank = (o) => (o.myStatus === 'pending' && !o.coverAdvisor && o.leaveStatus !== 'ended' ? 0 : o.coveredByMe && o.leaveStatus !== 'ended' ? 1 : 2);
  return offers.sort((a, b) => rank(a) - rank(b));
}

// --- The Coordinator offers the cover ------------------------------------------------------------------------

// Sets the groups of the students not covered yet (covered groups stay) and offers each to its candidates
export async function setGroups(user, id, { groups }) {
  const leave = await AdvisorLeave.findById(id).lean();
  if (!leave) throw new NotFoundError('Sick leave not found');
  if (leave.endedAt) throw new ConflictError('This sick leave has ended');
  const [openStudents, available] = await Promise.all([
    findAdviseeIds(leave.advisor),
    getAvailableAdvisors(id).then((list) => list.map((a) => a.id)),
  ]);
  const covering = leave.groups.filter((g) => g.coverAdvisor).map((g) => g.coverAdvisor);
  const problems = checkGroups({ groups, openStudents, available, advisorId: leave.advisor, covering });
  if (problems.length) throw new AppError(400, problems.join('; '));

  const now = new Date();
  const covered = leave.groups.filter((g) => g.coverAdvisor);
  const fresh = groups.map((g) => ({
    _id: new mongoose.Types.ObjectId(),
    students: g.students,
    candidates: [...new Set(g.candidates)],
    offers: [...new Set(g.candidates)].map((advisor) => ({ advisor, status: 'pending', offeredAt: now })),
  }));
  await AdvisorLeave.updateOne({ _id: id, endedAt: null }, { $set: { groups: [...covered, ...fresh] } });

  const advisor = await findUserById(leave.advisor);
  for (const group of fresh) {
    for (const candidate of group.candidates) {
      await safely('offer', () => notifyUser(candidate, leaveMessages.offer(advisor, group.students.length, leave.expectedReturn)));
    }
  }
  return getLeave(id);
}

// --- An advisor answers an offer --------------------------------------------------------------------------

export async function respond(user, id, groupId, accept) {
  const leave = await AdvisorLeave.findById(id).lean();
  if (!leave) throw new NotFoundError('Sick leave not found');
  if (leave.endedAt) throw new ConflictError('This sick leave has ended');
  const group = leave.groups.find((g) => sameId(g._id, groupId));
  if (!group) throw new NotFoundError('Group not found');
  const outcome = respondToOffer(group, user.id, accept);
  if (outcome.error) throw new AppError(outcome.error.status, outcome.error.message);
  if (accept && (await isAdvisorOnLeave(user.id))) throw new ConflictError('You are on sick leave yourself');

  const gid = new mongoose.Types.ObjectId(String(groupId));
  if (accept) {
    // The first to accept wins: only while the group has no cover (two accepting at once cannot both)
    const won = await AdvisorLeave.findOneAndUpdate(
      { _id: id, endedAt: null, groups: { $elemMatch: { _id: gid, coverAdvisor: null } } },
      { $set: { 'groups.$[g].coverAdvisor': user.id, 'groups.$[g].coveredAt': new Date(), 'groups.$[g].offers': outcome.offers } },
      { arrayFilters: [{ 'g._id': gid }], returnDocument: 'after' }
    ).lean();
    if (!won) throw new ConflictError('Another advisor has already taken this cover');
    await startCover(won, won.groups.find((g) => sameId(g._id, gid)), user.id);
  } else {
    await AdvisorLeave.updateOne({ _id: id, 'groups._id': gid }, { $set: { 'groups.$.offers': outcome.offers } });
    if (outcome.allDeclined) await notifyCoordinators(leaveMessages.allDeclined(await findUserById(leave.advisor)));
  }
  return listMyOffers(user);
}

// The cover takes the group's students; everyone concerned is told
async function startCover(leave, group, coverId) {
  const [advisor, cover] = await Promise.all([findUserById(leave.advisor), findUserById(coverId)]);
  const moved = await setTemporaryAdvisor(group.students, {
    coverId, originalId: leave.advisor, leaveId: leave._id, until: leave.expectedReturn, assignedBy: coverId,
  });
  const studentIds = moved.map((s) => s._id);
  const report = await reportFor(studentIds);
  await safely('standing at the start', () => keepStanding(leave._id, group._id, 'before', report));

  await safely('cover', () => notifyUser(coverId, leaveMessages.coverStarted(advisor, studentIds.length, leave.expectedReturn)));
  await safely('cover email', () => sendNotificationEmail(coverEmail(cover, advisor, report, leave.expectedReturn)));
  await notifyStudents(studentIds, 'advisor_cover_started', leaveMessages.studentStarted(cover, advisor, leave.expectedReturn));
  // Advisor chat: each student gets a chat with the temporary advisor, saying so
  await safely('cover chats', () => startCoverChats(studentIds, { coverId, advisorId: leave.advisor, until: leave.expectedReturn }));
  for (const offer of group.offers.filter((o) => o.status === 'closed')) {
    await safely('offer taken', () => notifyUser(offer.advisor, leaveMessages.offerTaken(advisor)));
  }
  await notifyCoordinators(leaveMessages.accepted(cover, advisor, studentIds.length));
}

// Keeps where a group's students stand at this moment ('before': the cover starts, 'after': it ends)
const keepStanding = (leaveId, groupId, moment, report) =>
  AdvisorLeave.updateOne({ _id: leaveId, 'groups._id': groupId }, { $set: { [`groups.$.${moment}`]: report.map(standingOf) } });

// --- Ending and extending ----------------------------------------------------------------------------------

// Ends a leave (on its return date, or early by the Coordinator): covered students go back to their
// advisor, open offers close, and everyone concerned is told. by: the Coordinator, or null for the job.
export async function endLeave(id, by = null, endReason = 'ended_early') {
  const ended = await AdvisorLeave.findOneAndUpdate(
    { _id: id, endedAt: null },
    { $set: { endedAt: new Date(), endedBy: by ? idOf(by) : null, endReason } },
    { returnDocument: 'after' }
  ).lean();
  if (!ended) {
    if (!(await AdvisorLeave.exists({ _id: id }))) throw new NotFoundError('Sick leave not found');
    throw new ConflictError('This sick leave has already ended');
  }
  // Offers nobody accepted are closed
  await AdvisorLeave.updateOne(
    { _id: id },
    { $set: { 'groups.$[].offers.$[open].status': 'closed', 'groups.$[].offers.$[open].respondedAt': new Date() } },
    { arrayFilters: [{ 'open.status': 'pending' }] }
  );

  const advisor = await findUserById(ended.advisor);
  let back = 0;
  for (const group of ended.groups.filter((g) => g.coverAdvisor)) {
    const moved = await restoreAdvisor(group.students, { coverId: group.coverAdvisor, originalId: ended.advisor, assignedBy: by ? idOf(by) : ended.advisor });
    back += moved.length;
    await safely('standing at the end', async () => keepStanding(ended._id, group._id, 'after', await reportFor(moved.map((s) => s._id))));
    await notifyStudents(moved.map((s) => s._id), 'advisor_cover_ended', leaveMessages.studentEnded(advisor));
    // Advisor chat: the temporary advisor's chat closes, the own advisor's opens again
    await safely('cover chats ended', () => endCoverChats(moved.map((s) => s._id), { coverId: group.coverAdvisor, advisorId: ended.advisor }));
    await safely('cover ended', () => notifyUser(group.coverAdvisor, leaveMessages.coverEnded(advisor, moved.length)));
  }
  await safely('advisor back', () => notifyUser(ended.advisor, leaveMessages.advisorBack(back)));
  return getLeave(id);
}

// The Coordinator moves the return date; the covers and the covered students are told
export async function extendLeave(id, { expectedReturn }) {
  const problems = checkReturnDate(`${expectedReturn}T00:00:00+02:00`);
  if (problems.length) throw new AppError(400, problems.join(', '));
  const until = new Date(`${expectedReturn}T00:00:00+02:00`);
  const leave = await AdvisorLeave.findOneAndUpdate({ _id: id, endedAt: null }, { $set: { expectedReturn: until } }, { returnDocument: 'after' }).lean();
  if (!leave) {
    if (!(await AdvisorLeave.exists({ _id: id }))) throw new NotFoundError('Sick leave not found');
    throw new ConflictError('This sick leave has already ended');
  }
  const advisor = await findUserById(leave.advisor);
  for (const group of leave.groups.filter((g) => g.coverAdvisor)) {
    await extendCover(group.students, { leaveId: leave._id, until });
    const cover = await findUserById(group.coverAdvisor);
    await safely('extended', () => notifyUser(group.coverAdvisor, leaveMessages.extendedForCover(advisor, until)));
    await notifyStudents(group.students, 'advisor_cover_started', leaveMessages.studentExtended(cover, until));
  }
  return getLeave(id);
}

// The daily job: ends every leave whose return date has come. → how many ended
export async function endDueLeaves(now = new Date()) {
  const open = await AdvisorLeave.find({ endedAt: null }).select('_id expectedReturn endedAt').lean();
  let ended = 0;
  for (const leave of open.filter((l) => isDueToEnd(l, now))) {
    await safely('end on date', async () => {
      await endLeave(leave._id, null, 'returned_on_date');
      ended += 1;
    });
  }
  return ended;
}

// --- The handover report -----------------------------------------------------------------------------------

const leaveStudentIds = (leave) => [
  ...new Set([...leave.groups.flatMap((g) => g.students.map((s) => String(s.id))), ...(leave.studentsWaiting ?? []).map((s) => String(s.id))]),
];

// Each student's status in a few lines (reasons, allowance, schedule status, waiting requests)
async function reportFor(studentIds) {
  if (!studentIds.length) return [];
  const [students, work] = await Promise.all([findStudents({ _id: { $in: studentIds } }), getStudentsWork(studentIds)]);
  const report = [];
  for (const student of students) {
    const summary = await safely('summary', () => getAdvisingSummary(student.studentId));
    if (!summary) continue;
    report.push(buildHandoverSummary(student, summary, work.get(String(student._id))?.pendingRequestTypes ?? []));
  }
  return report;
}

// The report of a leave: the Coordinator and the advisor on leave see every student; a cover or an
// advisor offered a group sees that group's students
export async function getReport(user, id) {
  const leave = await getLeave(id);
  if (user.role === 'coordinator' || sameId(leave.advisor.id, user.id)) return reportFor(leaveStudentIds(leave));
  const mine = leave.groups.filter((g) => (g.coverAdvisor && sameId(g.coverAdvisor.id, user.id)) || g.offers.some((o) => sameId(o.advisor.id, user.id)));
  if (!mine.length) throw new ForbiddenError('Only the Coordinator, the advisor on leave and the advisors asked to cover can see this report');
  return reportFor(mine.flatMap((g) => g.students.map((s) => s.id)));
}
