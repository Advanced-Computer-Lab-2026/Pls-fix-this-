// Validation: shape of academic-term input (date ordering lives in the rules)
import Joi from 'joi';
import { SEASONS } from './academicTerms.rules.js';

const fields = {
  academicYear: Joi.string().pattern(/^\d{4}\/\d{4}$/).messages({
    'string.pattern.base': 'academicYear must look like 2026/2027',
  }),
  season: Joi.string().valid(...SEASONS),
  startDate: Joi.date().iso(),
  endDate: Joi.date().iso(),
  teachingStartDate: Joi.date().iso(),
  teachingEndDate: Joi.date().iso(),
  registrationStartDate: Joi.date().iso(),
  registrationEndDate: Joi.date().iso(),
  advisingDeadline: Joi.date().iso(),
  swapDeadline: Joi.date().iso(),
};

// Creating a term: every field is required
export const createTermSchema = Joi.object(fields).options({ presence: 'required' });

// Updating a term: any subset of fields, but at least one
export const updateTermSchema = Joi.object(fields).min(1);

export const idParamSchema = Joi.object({
  id: Joi.string().hex().length(24).required().messages({
    'string.hex': 'id must be a valid ObjectId',
    'string.length': 'id must be a valid ObjectId',
  }),
});
