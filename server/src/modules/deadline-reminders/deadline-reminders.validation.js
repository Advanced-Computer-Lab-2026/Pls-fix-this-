// Validation: checks the shape of the query
import Joi from 'joi';

// GET /api/deadline-reminders (the reminders sent so far)
export const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});
