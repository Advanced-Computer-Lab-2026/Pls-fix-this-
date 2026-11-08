// Validation: checks the shape of request params and query
import Joi from 'joi';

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
