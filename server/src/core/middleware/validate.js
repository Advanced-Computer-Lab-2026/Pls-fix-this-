// Runs a validator (req) => error message | null and rejects with 400 on failure
import { AppError } from '../errors/AppError.js';

export function validate(validator) {
  return (req, res, next) => {
    const error = validator(req);
    if (error) throw new AppError(400, error);
    next();
  };
}
