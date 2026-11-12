// Validation: Joi schemas for graduation-plan requests (shape only, no database)
import Joi from 'joi';
import { PLAN_SEASONS } from './graduation_plans.rules.js';

// The university ID, e.g. 58-1001 or 64-12345 (same format as Team 5's advising routes)
const studentId = Joi.string()
  .pattern(/^\d{2}-\d{4,5}$/)
  .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' });

// One remaining course placed in one of the plan's terms
const assignment = Joi.object({
  courseCode: Joi.string().trim().min(1).max(20).required(),
  season: Joi.string()
    .valid(...PLAN_SEASONS)
    .required(),
});

const fields = {
  studentId,
  // Empty or partial is fine: an unfinished plan is saved as a private draft (106)
  assignments: Joi.array().items(assignment).max(100),
};

// Routes that take the student in the URL, e.g. /students/58-1001/planning
export const studentIdParamsSchema = Joi.object({ studentId: studentId.required() });

// Routes that take a plan in the URL, e.g. PATCH /graduation-plans/:planId
export const planIdParamsSchema = Joi.object({
  planId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'planId must be a valid id',
    'string.length': 'planId must be a valid id',
  }),
});

// Req 103
export const createPlanSchema = Joi.object({
  ...fields,
  studentId: fields.studentId.required(),
  assignments: fields.assignments.default([]),
});

// Req 104: the full new list of assignments (it replaces the old one; [] clears the plan).
// The student cannot change: a plan always belongs to the student it was created for.
export const updatePlanSchema = Joi.object({
  assignments: fields.assignments.required(),
});
