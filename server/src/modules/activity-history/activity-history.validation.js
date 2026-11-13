// Validation: checks the shape of params and query
import Joi from 'joi';
import { ACTION_TYPES, EXPORT_FORMATS, MAX_SEARCH_LENGTH, isCalendarDate } from './activity-history.rules.js';

const day = Joi.string()
  .trim()
  .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('date.day')))
  .messages({ 'date.day': '{#label} must be a real date written YYYY-MM-DD' });

// Search (req 125) and filters (req 124), shared by the list and the export
const criteria = {
  search: Joi.string().trim().allow('').max(MAX_SEARCH_LENGTH),
  action: Joi.string().valid(...ACTION_TYPES),
  from: day,
  to: day,
};

// YYYY-MM-DD strings sort the same way as the dates they name
const rangeInOrder = (value, helpers) =>
  value.from && value.to && value.from > value.to ? helpers.error('range.order') : value;
const withRangeCheck = (schema) =>
  schema.custom(rangeInOrder).messages({ 'range.order': 'from must be on or before to' });

// GET /api/activity-history?search=58-10&action=reopened&from=2026-11-01&to=2026-11-30&page=1
export const listQuerySchema = withRangeCheck(Joi.object({
  ...criteria,
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
}));

// GET /api/activity-history/export?format=csv&... (req 126: same search and filters as the list)
export const exportQuerySchema = withRangeCheck(Joi.object({
  ...criteria,
  format: Joi.string().valid(...EXPORT_FORMATS),
}));

// GET /api/activity-history/students/:studentId: the university ID, e.g. 58-1001 or 64-12345
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});