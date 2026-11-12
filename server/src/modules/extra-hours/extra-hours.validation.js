// Validation: checks the shape of request params and query
import Joi from 'joi';
import { COORDINATOR_DECISIONS } from './extra-hours.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': 'id must be a valid ObjectId',
  'string.length': 'id must be a valid ObjectId',
});

// GET /api/extra-hours-requests (req 84 list, req 85 search by student ID)
export const listQuerySchema = Joi.object({
  // Partial match, e.g. "58-10" finds 58-1001 and 58-1002
  studentId: Joi.string().trim().max(20).allow(''),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});

export const idParamsSchema = Joi.object({ id: objectId.required() });

// POST /api/extra-hours-requests (req 83)
export const createSchema = Joi.object({
  // The university ID, e.g. 58-1001 or 64-12345
  studentId: Joi.string()
    .trim()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
  courses: Joi.array().items(objectId).min(1).max(10).unique().required(),
  requestedHours: Joi.number().integer().min(1).max(34).required(),
});

// PATCH /api/extra-hours-requests/:id/decision (req 87)
export const decisionSchema = Joi.object({
  decision: Joi.string().valid(...COORDINATOR_DECISIONS).required(),
  note: Joi.string().trim().min(1).max(1000).required(),
});
