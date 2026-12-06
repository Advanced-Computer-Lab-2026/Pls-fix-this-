// Validation: the shape of the sick-leave requests' params, query and bodies
import Joi from 'joi';
import { REASON_MAX_LENGTH } from './advisor-leaves.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

// A calendar day such as 2026-12-20
const day = Joi.string()
  .trim()
  .pattern(/^\d{4}-\d{2}-\d{2}$/)
  .messages({ 'string.pattern.base': '{#label} must be a date in the YYYY-MM-DD format' });

// An advisor files their own leave; the Coordinator files one for an advisor (advisorId)
export const fileSchema = Joi.object({
  expectedReturn: day.required(),
  reason: Joi.string().trim().allow('').max(REASON_MAX_LENGTH),
  advisorId: objectId,
});

export const listQuerySchema = Joi.object({
  status: Joi.string().valid('awaiting_cover', 'covered', 'ended', 'open'),
});

export const idParamsSchema = Joi.object({ id: objectId.required() });
export const groupParamsSchema = Joi.object({ id: objectId.required(), groupId: objectId.required() });

// The groups for the students not covered yet: each its students and the advisors offered the cover
export const groupsSchema = Joi.object({
  groups: Joi.array()
    .min(1)
    .items(
      Joi.object({
        students: Joi.array().min(1).items(objectId).required(),
        candidates: Joi.array().min(1).items(objectId).required(),
      })
    )
    .required(),
});

export const extendSchema = Joi.object({ expectedReturn: day.required() });
