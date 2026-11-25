// Validation: checks the shape of the body, params and query
import Joi from 'joi';
import { COORDINATOR_DECISIONS, DECISIONS, REASON_CODES } from './exit-exams.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

export const idParamsSchema = Joi.object({ id: objectId.required() });

// POST /api/exit-exam-requests (req 108)
export const createSchema = Joi.object({
  // The university ID, e.g. 58-1001 or 64-12345
  studentId: Joi.string()
    .trim()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
  // The student's one remaining failed course
  courseId: objectId.required(),
  // Why it cannot be placed in the next Winter, Spring or Summer term
  reason: Joi.string().valid(...REASON_CODES).required(),
  explanation: Joi.string().trim().min(1).max(1000).required(), // any length up to 1000, just not empty
});

// GET /api/exit-exam-requests (the Coordinator's list of requests to decide on)
export const listQuerySchema = Joi.object({
  // Partial match, e.g. "58-10" finds 58-1001 and 58-1002
  studentId: Joi.string().trim().max(20).allow(''),
  decision: Joi.string().valid(...DECISIONS),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});

// PATCH /api/exit-exam-requests/:id/decision (req 109)
export const decisionSchema = Joi.object({
  decision: Joi.string().valid(...COORDINATOR_DECISIONS).required(),
  note: Joi.string().trim().min(1).max(1000).required(),
});

// GET /api/exit-exam-requests/eligibility (req 108: can an exit exam be requested, and for which course)
export const eligibilityQuerySchema = Joi.object({
  studentId: Joi.string()
    .trim()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});
