// Limits how often a route can be called; over the limit the error handler answers 429 { message }.
// Counts are kept in this process's memory, so they start again from zero when the server restarts.
import { rateLimit as expressRateLimit } from 'express-rate-limit';
import { AppError } from '../errors/AppError.js';

// Counts per client IP, unless `key` picks another value from the request (e.g. the email in the body)
export const rateLimit = ({ windowSeconds, limit, message, key }) =>
  expressRateLimit({
    windowMs: windowSeconds * 1000,
    limit,
    keyGenerator: key,
    // Tells the client how long to wait (Retry-After) without the older X-RateLimit-* headers
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) => next(new AppError(429, message)),
  });
