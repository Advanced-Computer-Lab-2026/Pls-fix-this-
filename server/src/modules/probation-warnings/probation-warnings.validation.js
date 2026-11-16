// Validation: checks the shape of the query
import Joi from 'joi';

// GET /api/probation-warnings (the warnings sent so far)
export const listQuerySchema = Joi.object({
  // Partial match, e.g. "58-10" finds 58-1001 and 58-1002
  studentId: Joi.string().trim().max(20).allow(''),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});
