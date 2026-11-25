// Validation: checks the shape of request params and query
import Joi from 'joi';
import {
  COORDINATOR_DECISIONS, DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES, NOT_SET,
} from './extra-hours.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

// GET /api/extra-hours-requests (req 84 list, req 85 search, req 86 filters)
export const listQuerySchema = Joi.object({
  // Only the requests for this academic term
  termId: objectId,
  // Partial match, e.g. "58-10" finds 58-1001 and 58-1002
  studentId: Joi.string().trim().max(20).allow(''),
  // Req 86: the requesting Advisor's id (choices from /filter-options)
  advisor: objectId,
  decision: Joi.string().valid(...DECISIONS),
  // "none" = not chosen / recorded yet
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTIONS, NOT_SET),
  settlementStatus: Joi.string().valid(...SETTLEMENT_STATUSES, NOT_SET),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});

export const idParamsSchema = Joi.object({ id: objectId.required() });

// The university ID, e.g. 58-1001 or 64-12345
const studentId = Joi.string()
  .trim()
  .pattern(/^\d{2}-\d{4,5}$/)
  .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' });

// GET /api/extra-hours-requests/mandatory-courses (req 83: mandatory courses to ask for in a term)
// GET /api/extra-hours-requests/eligibility (req 83: can extra hours be requested, and how many)
// uses the same query: { studentId, termId }
export const mandatoryCoursesQuerySchema = Joi.object({
  studentId: studentId.required(),
  termId: objectId.required(),
});

// POST /api/extra-hours-requests (req 83)
export const createSchema = Joi.object({
  studentId: studentId.required(),
  // The academic term the extra hours are for
  termId: objectId.required(),
  courses: Joi.array().items(objectId).min(1).max(10).unique().required(),
  requestedHours: Joi.number().integer().min(1).max(34).required(),
});

// PATCH /api/extra-hours-requests/:id/decision (req 87)
export const decisionSchema = Joi.object({
  decision: Joi.string().valid(...COORDINATOR_DECISIONS).required(),
  note: Joi.string().trim().min(1).max(1000).required(),
});
