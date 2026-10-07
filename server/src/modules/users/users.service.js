// Service: all business logic; the only file that uses the model
import bcrypt from 'bcryptjs';
import User from './user.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';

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

export async function updateAccountStatus(userId, isActive) {
  const user = await User.findById(userId);
  
  if (!user) {
    throw new NotFoundError('User not found');
  }

  user.isActive = isActive;
  await user.save();
  
  return user.toJSON();
}

// One student with their advisor's name and email, or null
export function findStudentById(id) {
  return User.findOne({ _id: id, role: 'student' }).populate('advisorId', ADVISOR_FIELDS).lean();
}
