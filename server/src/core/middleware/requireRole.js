// Allows the request only if req.user has one of the given roles
import { AppError } from '../errors/AppError.js';

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user?.role)) throw new AppError(403, 'Forbidden');
    next();
  };
}
