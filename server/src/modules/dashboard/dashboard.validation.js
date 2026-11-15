// Validation: checks the shape of the query
import Joi from 'joi';
import { REQUEST_TYPE_KEYS, STATUSES_BY_TYPE, STUDENT_TYPE_KEYS } from './dashboard.rules.js';

const ALL_STATUSES = [...new Set(Object.values(STATUSES_BY_TYPE).flat())];

// GET /api/dashboard (req 122): every filter is optional; they combine with AND
export const dashboardQuerySchema = Joi.object({
  studentType: Joi.string().valid(...STUDENT_TYPE_KEYS),
  status: Joi.string().valid(...ALL_STATUSES),
  requestType: Joi.string().valid(...REQUEST_TYPE_KEYS),
  // An Advisor's id, or "none" for advising students without an Advisor
  advisor: Joi.alternatives().try(Joi.string().hex().length(24), Joi.string().valid('none')),
  // Only students with at least one request waiting on a decision
  pendingOnly: Joi.boolean(),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});
