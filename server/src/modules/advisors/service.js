import mongoose from 'mongoose';
import User from '../users/user.model.js';
import { AdvisorError, parseEmail } from './validation.js';
import { notifyAdvisorAdded, notifyAdvisorRemoved } from './advisorNotification.service.js';
import { notifyAdvisorAssigned } from '../staff-notifications/staff-notifications.service.js';
import { isAdvisorOnLeave } from '../advisor-leaves/advisor-leaves.service.js';

const FIELDS = 'fullName gucEmail isActive inAdvisingSystem';

const toAdvisor = (u) => ({
  id: u._id,
  fullName: u.fullName,
  gucEmail: u.gucEmail,
  accountStatus: u.isActive ? 'active' : 'inactive',
  inAdvisingSystem: u.inAdvisingSystem === true,
});
const STUDENT_OUT = 'fullName gucEmail studentId studentType major currentSemester advisorId';

const toAssignment = (s) => ({
  id: s._id,
  fullName: s.fullName,
  gucEmail: s.gucEmail,
  studentId: s.studentId,
  assignedAdvisor: s.advisorId && {
    id: s.advisorId._id,
    fullName: s.advisorId.fullName,
    gucEmail: s.advisorId.gucEmail,
  },
});

const requireId = (value, label) => {
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    throw new AdvisorError(400, `${label} is not a valid id`);
  }
  return value;
};

// Reqs 11-12: every advisor currently in the advising system, sorted by name, with how many
// students each advises (removing an advisor unassigns those students). Deactivated accounts
// stay listed, marked inactive, so the coordinator can still remove them.
export async function listAdvisors() {
  const advisors = await User.find({ role: 'advisor', inAdvisingSystem: true })
    .select(FIELDS)
    .sort({ fullName: 1 })
    .lean();
  const counts = await User.aggregate([
    { $match: { role: 'student', advisorId: { $in: advisors.map((advisor) => advisor._id) } } },
    { $group: { _id: '$advisorId', count: { $sum: 1 } } },
  ]);
  const studentCount = new Map(counts.map((row) => [String(row._id), row.count]));
  return advisors.map((advisor) => ({
    ...toAdvisor(advisor),
    assignedStudentCount: studentCount.get(String(advisor._id)) ?? 0,
  }));
}

// Shows the advisor's full name once a valid email is entered
export async function lookupAdvisor(rawEmail) {
  const gucEmail = parseEmail(rawEmail);
  const user = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!user) throw new AdvisorError(404, 'No advisor account found with this email');
  return toAdvisor(user);
}

export async function addAdvisor(rawEmail, performedBy) {
  const gucEmail = parseEmail(rawEmail);

  // One atomic update, so two coordinators can't both "add" the same advisor
  const updated = await User.findOneAndUpdate(
    { gucEmail, role: 'advisor', isActive: true, inAdvisingSystem: { $ne: true } },
    { $set: { inAdvisingSystem: true } },
    { new: true }
  ).select(FIELDS).lean();

  if (updated) {
    // Req 13: email only after the change is saved. A failed email never throws.
    const emailResult = await notifyAdvisorAdded(updated, performedBy);
    return { ...toAdvisor(updated), emailSent: emailResult.sent };
  }

  // Not updated: find out why, so the message is accurate
  const existing = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!existing) throw new AdvisorError(404, 'No advisor account found with this email');
  if (!existing.isActive) throw new AdvisorError(400, 'This advisor account is deactivated');
  throw new AdvisorError(409, 'This advisor is already in the advising system');
}

export async function removeAdvisor(rawEmail, performedBy) {
  const gucEmail = parseEmail(rawEmail);

  // Atomic soft-remove: nothing is deleted, history keeps pointing at this user
  const updated = await User.findOneAndUpdate(
    { gucEmail, role: 'advisor', inAdvisingSystem: true },
    { $set: { inAdvisingSystem: false } },
    { new: true }
  ).select(FIELDS).lean();

  if (updated) {
    // The removed advisor's students become unassigned, and their open history entry ends now.
    // Two updates: a student given an advisor directly (e.g. by a seed) may have no history array,
    // and MongoDB refuses array updates on a missing array. Each update covers every student at once,
    // and both match on advisorId, so a student reassigned in between is left alone.
    const now = new Date();
    await User.updateMany(
      { role: 'student', advisorId: updated._id, advisorHistory: { $elemMatch: { advisor: updated._id, to: null } } },
      { $set: { 'advisorHistory.$[open].to': now } },
      { arrayFilters: [{ 'open.advisor': updated._id, 'open.to': null }] }
    );
    await User.updateMany({ role: 'student', advisorId: updated._id }, { $unset: { advisorId: '' } });

    // Req 13: email only after the soft-remove is saved
    const emailResult = await notifyAdvisorRemoved(updated, performedBy);
    return { ...toAdvisor(updated), emailSent: emailResult.sent };
  }

  const existing = await User.findOne({ gucEmail, role: 'advisor' }).select(FIELDS).lean();
  if (!existing) throw new AdvisorError(404, 'No advisor account found with this email');
  throw new AdvisorError(409, 'This advisor is not in the advising system');
}

export async function assignAdvisor(rawStudentId, rawAdvisorId, assignedBy) {
  const studentId = requireId(rawStudentId, 'Student id');
  const advisorId = requireId(rawAdvisorId, 'Advisor id');

  const advisor = await User.findOne({ _id: advisorId, role: 'advisor' }).select(FIELDS).lean();
  if (!advisor) throw new AdvisorError(404, 'Advisor not found');
  if (!advisor.isActive) throw new AdvisorError(400, 'This advisor account is deactivated');
  if (advisor.inAdvisingSystem !== true) {
    throw new AdvisorError(400, 'This advisor is not in the advising system');
  }
  // Sprint 3: an advisor on sick leave gets no new students (their students are covered meanwhile)
  if (await isAdvisorOnLeave(advisor._id)) {
    throw new AdvisorError(409, 'This advisor is on sick leave; choose another advisor');
  }

  // One atomic update: switch the advisor, close the open history entry at the moment the new one
  // starts, and log the new one. Nothing else on the student is touched, so schedule, requests and
  // plans (other collections pointing at the student) are preserved. An update pipeline is needed
  // because a single update cannot both edit and append to the same array.
  const now = new Date();
  const entry = {
    advisor: advisor._id,
    assignedAt: now,
    ...(assignedBy && { assignedBy: new mongoose.Types.ObjectId(String(assignedBy)) }),
    to: null,
  };
  const updated = await User.findOneAndUpdate(
    { _id: studentId, role: 'student', studentType: 'advising', advisorId: { $ne: advisor._id } },
    [
      {
        $set: {
          advisorId: advisor._id,
          advisorHistory: {
            $concatArrays: [
              {
                $map: {
                  input: { $ifNull: ['$advisorHistory', []] },
                  as: 'previous',
                  in: {
                    $cond: [
                      { $ifNull: ['$$previous.to', false] },
                      '$$previous',
                      { $mergeObjects: ['$$previous', { to: now }] },
                    ],
                  },
                },
              },
              [entry],
            ],
          },
        },
      },
    ],
    { new: true, updatePipeline: true }
  ).select(STUDENT_OUT).populate('advisorId', 'fullName gucEmail').lean();
  if (updated) {
    // Req 119: tell the new advisor (only after the assignment is saved; a failure is only logged)
    await notifyAdvisorAssigned(advisor._id, updated);
    return toAssignment(updated);
  }

  // Not updated: find out why
  const student = await User.findOne({ _id: studentId, role: 'student' }).select('studentType').lean();
  if (!student) throw new AdvisorError(404, 'Student not found');
  if (student.studentType !== 'advising') {
    throw new AdvisorError(400, 'Only advising students can be assigned an advisor');
  }
  throw new AdvisorError(409, 'This advisor is already assigned to this student');
}

// --- Sprint 3: sick-leave cover ------------------------------------------------------------------
// While an advisor is on sick leave, the cover becomes the student's advisor (a temporary entry in the
// history), so every existing check of "the student's own advisor" works for the cover; when the leave
// ends the original advisor is put back. Both are one atomic update, like assignAdvisor above, and
// only switch a student who is still with the expected advisor (fromAdvisorId).

// The history update: close the open entry at `now`, and append `entry`
const switchPipeline = (advisorId, entry, now) => [
  {
    $set: {
      advisorId,
      advisorHistory: {
        $concatArrays: [
          {
            $map: {
              input: { $ifNull: ['$advisorHistory', []] },
              as: 'previous',
              in: {
                $cond: [{ $ifNull: ['$$previous.to', false] }, '$$previous', { $mergeObjects: ['$$previous', { to: now }] }],
              },
            },
          },
          [entry],
        ],
      },
    },
  },
];
const oid = (value) => new mongoose.Types.ObjectId(String(value?._id ?? value));

// Moves each student who is still with `fromAdvisorId` to `toAdvisorId`. → the students moved
async function switchStudents(studentIds, fromAdvisorId, toAdvisorId, assignedBy, extra = {}) {
  const now = new Date();
  const moved = [];
  for (const studentId of studentIds) {
    const entry = { advisor: oid(toAdvisorId), assignedAt: now, to: null, ...(assignedBy && { assignedBy: oid(assignedBy) }), ...extra };
    const updated = await User.findOneAndUpdate(
      { _id: oid(studentId), role: 'student', studentType: 'advising', advisorId: oid(fromAdvisorId) },
      switchPipeline(oid(toAdvisorId), entry, now),
      { returnDocument: 'after', updatePipeline: true }
    ).select(STUDENT_OUT).lean();
    if (updated) moved.push(updated);
  }
  return moved;
}

// The cover takes the students of the advisor on leave until `until`. → the students moved
export function setTemporaryAdvisor(studentIds, { coverId, originalId, leaveId, until, assignedBy }) {
  return switchStudents(studentIds, originalId, coverId, assignedBy, {
    temporary: true, coverFor: oid(originalId), leave: oid(leaveId), until: new Date(until),
  });
}

// The leave ended: students still with the cover go back to the original advisor. → the students moved
export function restoreAdvisor(studentIds, { coverId, originalId, assignedBy }) {
  return switchStudents(studentIds, coverId, originalId, assignedBy);
}

// The leave was extended: the covered students' open entries get the new end date
export async function extendCover(studentIds, { leaveId, until }) {
  await User.updateMany(
    { _id: { $in: studentIds.map(oid) }, advisorHistory: { $elemMatch: { leave: oid(leaveId), to: null } } },
    { $set: { 'advisorHistory.$[open].until': new Date(until) } },
    { arrayFilters: [{ 'open.leave': oid(leaveId), 'open.to': null }] }
  );
}

// The ids of the advising students an advisor has now
export async function findAdviseeIds(advisorId) {
  const students = await User.find({ role: 'student', studentType: 'advising', isActive: true, advisorId: oid(advisorId) }).select('_id').lean();
  return students.map((s) => s._id);
}

// Req 15: an advising student sees the name and email of their own assigned advisor
export async function getMyAdvisor(rawUserId) {
  if (!rawUserId) throw new AdvisorError(401, 'Authentication required');
  const userId = requireId(String(rawUserId), 'User id');

  const student = await User.findOne({ _id: userId, role: 'student' })
    .select('studentType advisorId')
    .populate('advisorId', 'fullName gucEmail')
    .lean();
  if (!student) throw new AdvisorError(404, 'Student not found');
  if (student.studentType !== 'advising') {
    throw new AdvisorError(403, 'Only advising students have an assigned advisor');
  }

  const advisor = student.advisorId;
  return {
    assignedAdvisor: advisor ? { fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
  };
}