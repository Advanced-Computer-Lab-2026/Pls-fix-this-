// Validation: Joi schemas for graduation-plan requests (shape only, no database)
import Joi from 'joi';
import { isCalendarDate } from '../../core/utils/cairoDate.js';
import {
  DECISIONS,
  LISTED_STATUSES,
  MAX_EXTRA_SEMESTERS,
  NOTE_MAX_LENGTH,
  PLAN_SEASONS,
} from './graduation_plans.rules.js';

// The university ID, e.g. 58-1001 or 64-12345 (same format as Team 5's advising routes)
const studentId = Joi.string()
  .pattern(/^\d{2}-\d{4,5}$/)
  .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' });

// One remaining course placed in one of the plan's terms, e.g.
// { courseCode: 'CSEN 701', academicYear: '2027/2028', season: 'Winter' }
const assignment = Joi.object({
  courseCode: Joi.string().trim().min(1).max(20).required(),
  academicYear: Joi.string()
    .pattern(/^\d{4}\/\d{4}$/)
    .required()
    .messages({ 'string.pattern.base': 'academicYear must look like 2026/2027' }),
  season: Joi.string()
    .valid(...PLAN_SEASONS)
    .required(),
});

// Semesters the Advisor added after semester 10 (Add semester / Remove last semester)
const extraSemesters = Joi.number().integer().min(0).max(MAX_EXTRA_SEMESTERS);

const fields = {
  studentId,
  // Empty or partial is fine: an unfinished plan is saved as a private draft (106)
  assignments: Joi.array().items(assignment).max(150),
  extraSemesters,
};

// Routes that take the student in the URL, e.g. /students/58-1001/planning
export const studentIdParamsSchema = Joi.object({ studentId: studentId.required() });

// GET .../planning?extraSemesters=2: the plan's terms with that many added semesters
export const planningQuerySchema = Joi.object({ extraSemesters });

// Routes that take a plan in the URL, e.g. PATCH /graduation-plans/:planId
export const planIdParamsSchema = Joi.object({
  planId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'planId must be a valid id',
    'string.length': 'planId must be a valid id',
  }),
});

// A calendar day such as 2026-11-12 (the same as the mandatory-removal filters)
const calendarDate = Joi.string()
  .trim()
  .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid')))
  .messages({ 'any.invalid': '{#label} must be a date in the YYYY-MM-DD format' });

// Reqs 111-112: search (student ID, Advisor name or GUC email), and filters by status, the
// submitting Advisor and the submission date (one calendar day)
export const listQuerySchema = Joi.object({
  search: Joi.string().trim().allow('').max(100),
  status: Joi.string().valid(...LISTED_STATUSES),
  advisor: Joi.string().hex().length(24).messages({
    'string.hex': 'advisor must be a valid id',
    'string.length': 'advisor must be a valid id',
  }),
  submittedOn: calendarDate,
});

// Req 113: accept or reject, always with a response note
export const decisionSchema = Joi.object({
  decision: Joi.string()
    .valid(...DECISIONS)
    .required(),
  responseNote: Joi.string().trim().min(1).max(NOTE_MAX_LENGTH).required(),
});

// Req 103
export const createPlanSchema = Joi.object({
  ...fields,
  studentId: fields.studentId.required(),
  assignments: fields.assignments.default([]),
  extraSemesters: fields.extraSemesters.default(0),
});

// Req 104: the full new list of assignments (it replaces the old one; [] clears the plan), and
// optionally a new number of added semesters (left out: unchanged). The student cannot change.
export const updatePlanSchema = Joi.object({
  assignments: fields.assignments.required(),
  extraSemesters: fields.extraSemesters,
});
