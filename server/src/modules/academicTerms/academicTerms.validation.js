// Validation: shape of academic-term input (date ordering lives in the rules)
import Joi from 'joi';
import { SEASONS } from './academicTerms.rules.js';

// Plain messages: an empty date box arrives as '' and Joi would call it "not in ISO 8601 date format".
// Each message starts with the field's key so the form can show it under that field.
const date = () =>
  Joi.date().iso().invalid('').messages({
    'any.invalid': '{{#label}} is required',
    'any.required': '{{#label}} is required',
    'date.base': '{{#label}} is required',
    'date.format': '{{#label}} is not a valid date',
  })
    // one problem per field: an empty box is "required", not also "not a valid date"
    .error((errors) => errors.slice(0, 1));

const fields = {
  academicYear: Joi.string().pattern(/^\d{4}\/\d{4}$/).messages({
    'any.required': '{{#label}} is required',
    'string.empty': '{{#label}} is required',
    'string.pattern.base': 'academicYear must look like 2026/2027',
  }),
  season: Joi.string().empty('').valid(...SEASONS).messages({
    'any.required': '{{#label}} is required',
    'string.empty': '{{#label}} is required',
    'any.only': `{{#label}} must be ${SEASONS.join(', ')}`,
  }),
  startDate: date(),
  endDate: date(),
  teachingStartDate: date(),
  teachingEndDate: date(),
  registrationStartDate: date(),
  registrationEndDate: date(),
  advisingDeadline: date(),
  swapDeadline: date(),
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
