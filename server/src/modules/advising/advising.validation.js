// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import { ADVISING_REASONS } from '../users/users.service.js';
import { SCHEDULE_STATUSES, PENDING_REQUEST_TYPES } from './advising.constants.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

// Reqs 51-52
export const listStudentsQuerySchema = Joi.object({
  search: Joi.string().trim().allow('').max(100),
  advisor: objectId,
  major: Joi.string().trim(),
  reason: Joi.string().valid(...ADVISING_REASONS),
  status: Joi.string().valid(...SCHEDULE_STATUSES),
  pendingType: Joi.string().valid(...PENDING_REQUEST_TYPES),
});

// Req 53
export const studentIdParamsSchema = Joi.object({ id: objectId.required() });
