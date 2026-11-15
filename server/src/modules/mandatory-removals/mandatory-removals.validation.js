// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import { isCalendarDate } from '../../core/utils/cairoDate.js';
import {
  REMOVAL_REASONS,
  REMOVAL_STATUSES,
  DECISIONS,
  NOTE_MAX_LENGTH,
  DETAILS_MIN_LENGTH,
  DETAILS_MAX_LENGTH,
} from './mandatory-removals.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

// The university ID, e.g. 58-1001 or 64-12345
const studentId = Joi.string()
  .trim()
  .pattern(/^\d{2}-\d{4,5}$/)
  .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' });

const courseCode = Joi.string().trim().min(2).max(20);

// A calendar day such as 2026-11-12
const calendarDate = Joi.string()
  .trim()
  .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid')))
  .messages({ 'any.invalid': '{#label} must be a date in the YYYY-MM-DD format' });

// Req 64
export const createSchema = Joi.object({
  studentId: studentId.required(),
  courseCode: courseCode.required(),
  reason: Joi.string()
    .valid(...REMOVAL_REASONS)
    .required(),
  pairedCourseCode: Joi.when('reason', {
    is: 'restricted_pair',
    then: courseCode.required(),
    otherwise: Joi.any().strip(),
  }),
  details: Joi.string().trim().min(DETAILS_MIN_LENGTH).max(DETAILS_MAX_LENGTH).required(),
});

// Reqs 65-67: search, Advisor, status and submission date range (both days included)
export const listQuerySchema = Joi.object({
  search: Joi.string().trim().allow('').max(100),
  advisor: objectId,
  status: Joi.string().valid(...REMOVAL_STATUSES),
  from: calendarDate,
  to: calendarDate,
}).custom((value, helpers) =>
  value.from && value.to && value.from > value.to ? helpers.error('date.range') : value
).messages({ 'date.range': '"from" must be on or before "to"' });

// Req 69: approve or reject, always with a response note
export const decisionSchema = Joi.object({
  decision: Joi.string()
    .valid(...DECISIONS)
    .required(),
  responseNote: Joi.string().trim().min(1).max(NOTE_MAX_LENGTH).required(),
});

// Req 68
export const idParamsSchema = Joi.object({ id: objectId.required() });

export const studentIdParamsSchema = Joi.object({ studentId: studentId.required() });

// Req 64: the reasons that apply to one of the student's mandatory courses
export const reasonsParamsSchema = Joi.object({ studentId: studentId.required(), courseCode: courseCode.required() });
