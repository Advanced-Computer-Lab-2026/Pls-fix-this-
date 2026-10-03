// Validation: shape of academic-term input (date ordering lives in the rules)
import Joi from 'joi';
import { SEASONS } from './academicTerms.model.js';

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
