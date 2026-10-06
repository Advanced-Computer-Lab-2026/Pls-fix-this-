// Service: all business logic; the only file that uses the model
import bcrypt from 'bcryptjs';
import User from './user.model.js';
import { NotFoundError } from '../../core/errors/AppError.js';

// A bcrypt hash that matches no password, compared against when an email is unknown
const DUMMY_HASH = '$2b$10$aDdI9WHdZPvlpUi0mCpp7Of4n9/DJqWnUY6Uc5t26CtGCEj29QUHC';

export function findUserById(id) {
  return User.findById(id).lean();
}

// The account for an email and password, or null if either is wrong or inactive

export async function findUserByCredentials(gucEmail, password) {
  
  const user = await User.findOne({ gucEmail, isActive: true }).select('+password');
  
  if (!user) {
    // Takes as long as a real comparison, so response time does not reveal which emails exist
    await bcrypt.compare(password, DUMMY_HASH);
    return null;
  }
  // toJSON drops the password hash before the account leaves this module
  return (await user.comparePassword(password)) ? user.toJSON() : null;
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
