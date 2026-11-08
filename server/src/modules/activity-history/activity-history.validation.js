// Validation: checks the shape of the query
import Joi from 'joi';
import { ACTION_TYPES, isCalendarDate } from './activity-history.rules.js';

const day = Joi.string()
  .trim()
  .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('date.day')))
  .messages({ 'date.day': '{#label} must be a real date written YYYY-MM-DD' });

// GET /api/activity-history?action=reopened&from=2026-11-01&to=2026-11-30  (req 124)
export const listQuerySchema = Joi.object({
  action: Joi.string().valid(...ACTION_TYPES),
  from: day,
  to: day,
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
})
  // YYYY-MM-DD strings sort the same way as the dates they name
  .custom((value, helpers) =>
    value.from && value.to && value.from > value.to ? helpers.error('range.order') : value)
  .messages({ 'range.order': 'from must be on or before to' });

// GET /api/activity-history/students/:studentId: the university ID, e.g. 58-1001 or 64-12345
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});
