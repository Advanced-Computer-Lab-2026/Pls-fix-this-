// Temporary mock auth: reads the user id from the x-mock-user-id header.
// Team 1 replaces the body with JWT verification; req.user keeps the same shape.
import mongoose from 'mongoose';
import { AppError } from '../errors/AppError.js';
import { findUserById } from '../../modules/users/users.service.js';

export async function auth(req, res, next) {
  const userId = req.get('x-mock-user-id');
  if (!mongoose.isValidObjectId(userId)) throw new AppError(401, 'Not authenticated');

  const user = await findUserById(userId);
  if (!user || !user.isActive) throw new AppError(401, 'Not authenticated');

  req.user = { id: user._id.toString(), name: user.fullName, email: user.gucEmail, role: user.role };
  next();
}
