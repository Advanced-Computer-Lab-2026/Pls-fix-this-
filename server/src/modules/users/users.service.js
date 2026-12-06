// Service: all business logic; the only file that uses the model
import bcrypt from 'bcryptjs';
import User from './user.model.js';
import { buildAccountStatus, buildProfile } from './users.rules.js';
import { NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { loadWorkflowContext } from '../student_list/services/workflowContext.service.js';
import { calculateWorkflowStatus } from '../student_list/services/workflowStatus.service.js';

// A bcrypt hash that matches no password, compared against when an email is unknown
const DUMMY_HASH = '$2b$10$aDdI9WHdZPvlpUi0mCpp7Of4n9/DJqWnUY6Uc5t26CtGCEj29QUHC';

export { ADVISING_REASONS } from './user.model.js';

const ADVISOR_FIELDS = 'fullName gucEmail';

export function findUserById(id) {
  return User.findById(id).lean();
}

// The account for an email and password, or null if either is wrong. A deactivated account is
// returned too: the auth service answers it with 403, which tells its owner why the login failed.
export async function findUserByCredentials(gucEmail, password) {
  const user = await User.findOne({ gucEmail }).select('+password');
  if (!user) {
    // Takes as long as a real comparison, so response time does not reveal which emails exist
    await bcrypt.compare(password, DUMMY_HASH);
    return null;
  }
  // toJSON drops the password hash before the account leaves this module
  return (await user.comparePassword(password)) ? user.toJSON() : null;
}

// Students matching a filter, sorted by student ID, with their advisor's name and email
export function findStudents(filter = {}) {
  return User.find({ ...filter, role: 'student' })
    .sort({ studentId: 1 })
    .populate('advisorId', ADVISOR_FIELDS)
    .lean();
}

// The active account for an email, or null
export function findActiveUserByEmail(gucEmail) {
  return User.findOne({ gucEmail, isActive: true }).lean();
}

// Replaces the password of an active account; false if there is no such account
export async function setPassword(userId, password) {
  const user = await User.findOne({ _id: userId, isActive: true });
  if (!user) return false;
  // Assigned and saved, not an update query, so the pre-save hook hashes it
  user.password = password;
  await user.save();
  return true;
}

// The profile a user sees for their own account. A student's schedule status is worked out on
// every call by the student list module's workflow rules; it is never stored on the user.
export async function getProfile(userId) {
  // advisorId points at another account in this same collection
  const user = await User.findById(userId)
    .populate('advisorId', 'fullName gucEmail')
    .populate('advisorHistory.coverFor', 'fullName gucEmail') // Sprint 3: a temporary advisor's cover
    .lean();
  if (!user) throw new NotFoundError('User not found');
  if (user.role !== 'student') return buildProfile(user);

  const context = (await loadWorkflowContext([user._id])).get(String(user._id));
  return buildProfile(user, calculateWorkflowStatus(user, context).status);
}

// Activates or deactivates an account. Only the flag changes: the account and everything that
// points at it are kept.
export async function updateAccountStatus(userId, isActive) {
  // One update of the one field. Loading the document and saving it would validate the whole
  // record again, so an account whose stored record is incomplete could never be deactivated.
  const user =
    (await User.findOneAndUpdate({ _id: userId, isActive: { $ne: isActive } }, { isActive }, { new: true }).lean()) ??
    // Nothing was written: the account already has this status, or there is no such account
    (await User.findById(userId).lean());
  if (!user) throw new NotFoundError('User not found');

  return buildAccountStatus(user);
}

const DEFAULT_PAGE_SIZE = 20;

// Req 10: every account an administrator may activate or deactivate, staff and students alike,
// including deactivated ones, sorted by role then name. Each row has the same shape as the
// response of PATCH /api/users/:id/status, so a client can update the row in place.
// page and limit are converted here: in Express 5 the validated query does not reach the controller.
export async function listAccounts({ search, role, accountStatus, page, limit } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;

  const filter = {};
  if (role) filter.role = role;
  if (accountStatus) filter.isActive = accountStatus === 'active';
  if (search?.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ fullName: pattern }, { gucEmail: pattern }, { studentId: pattern }];
  }

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ role: 1, fullName: 1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    User.countDocuments(filter),
  ]);
  return { users: users.map(buildAccountStatus), page: pageNumber, limit: pageSize, total };
}

// Active advisors in the advising system, by name (used by Team 5's Advisor filter, req 52)
export function findAdvisingAdvisors() {
  return User.find({ role: 'advisor', isActive: true, inAdvisingSystem: true })
    .select('fullName gucEmail')
    .sort({ fullName: 1 })
    .lean();
}

// Active Coordinators' ids (Team 2's staff notifications, req 120)
export function findActiveCoordinators() {
  return User.find({ role: 'coordinator', isActive: true }).select('_id').lean();
}

// One student by university ID (e.g. 58-1001) with their advisor's name and email, or null
export function findStudentByStudentId(studentId) {
  return User.findOne({ studentId, role: 'student' }).populate('advisorId', ADVISOR_FIELDS).lean();
}