// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import { ADVISING_REASONS } from '../users/users.service.js';
import { ADVISING_STATUS } from '../student_list/constants/workflowStatus.js';
import { PENDING_REQUEST_TYPES } from './advising.constants.js';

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
  status: Joi.string().valid(...Object.values(ADVISING_STATUS)),
  pendingType: Joi.string().valid(...PENDING_REQUEST_TYPES),
});

// Req 63: the term whose draft the mandatory courses go into
export const termQuerySchema = Joi.object({ termId: objectId.required() });

export const mandatorySelectionSchema = Joi.object({
  termId: objectId.required(),
  courses: Joi.array()
    .items(Joi.object({ courseCode: Joi.string().trim().min(2).max(20).required(), offeringId: objectId.required() }))
    .min(1)
    .max(15)
    .required(),
});

// Reqs 53 and 61: the university ID, e.g. 58-1001 or 64-12345
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});

// Req 60: the season the bachelor project is taken in
export const bachelorProjectSchema = Joi.object({ season: Joi.string().valid('Winter', 'Spring').required() });
