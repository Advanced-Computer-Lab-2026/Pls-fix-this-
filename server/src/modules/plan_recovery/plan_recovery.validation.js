// Validation: Joi schemas for the Living plan (shape only, no database)
import Joi from 'joi';
import { PLAN_SEASONS } from '../graduation_plans/graduation_plans.rules.js';

// One affected course and the term the student picked for it
const choice = Joi.object({
  courseCode: Joi.string().trim().min(1).max(20).required(),
  academicYear: Joi.string()
    .pattern(/^\d{4}\/\d{4}$/)
    .required()
    .messages({ 'string.pattern.base': 'academicYear must look like 2026/2027' }),
  season: Joi.string()
    .valid(...PLAN_SEASONS)
    .required(),
});

// Preview or save: the student's picks (a course left out gets the recommended option)
export const choicesSchema = Joi.object({
  choices: Joi.array().items(choice).max(50).unique('courseCode').required(),
});

// "What if I fail this?": up to 3 courses of the running term (nothing is saved)
export const whatIfSchema = Joi.object({
  courseCodes: Joi.array().items(Joi.string().trim().min(1).max(20)).min(1).max(3).unique().required(),
});

// /plan-recovery/students/58-1001
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});
