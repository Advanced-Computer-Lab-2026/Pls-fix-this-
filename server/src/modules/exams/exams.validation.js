// Validation: the shape of exam-schedule and exam-clash input (no database)
import Joi from 'joi';
import { isCalendarDate } from '../../core/utils/cairoDate.js';
import { TIME_PATTERN } from '../../core/utils/time.js';
import { EXAM_KINDS, CASE_STATUSES, CLASH_KINDS } from './exams.rules.js';

const objectId = Joi.string().hex().length(24).messages({ 'string.length': '{#label} must be a valid id', 'string.hex': '{#label} must be a valid id' });

const fields = {
  termId: objectId,
  kind: Joi.string().valid(...EXAM_KINDS),
  courseCode: Joi.string().trim().uppercase().max(20),
  date: Joi.string()
    .trim()
    .custom((value, helpers) => (isCalendarDate(value) ? value : helpers.error('any.invalid')))
    .messages({ 'any.invalid': '{#label} must be a date in the YYYY-MM-DD format' }),
  startTime: Joi.string().trim().pattern(TIME_PATTERN).messages({ 'string.pattern.base': '{#label} must be a time such as 09:00' }),
  durationMinutes: Joi.number().integer().min(30).max(360),
};

// GET /exams?termId=&kind=  and  GET /exams/clash-report?termId=&kind=
export const termKindQuerySchema = Joi.object({ termId: fields.termId.required(), kind: fields.kind.required() });

// POST /exams
export const createExamSchema = Joi.object({
  termId: fields.termId.required(),
  kind: fields.kind.required(),
  courseCode: fields.courseCode.required(),
  date: fields.date.required(),
  startTime: fields.startTime.required(),
  durationMinutes: fields.durationMinutes,
});

// PATCH /exams/:id
export const updateExamSchema = Joi.object({
  date: fields.date,
  startTime: fields.startTime,
  durationMinutes: fields.durationMinutes,
}).min(1);

// GET /exams/swap-check?firstId=&secondId=  and  POST /exams/swap { firstId, secondId }
export const swapSchema = Joi.object({ firstId: objectId.required(), secondId: objectId.required() });

// POST /exams/publish { termId, kind }
export const publishSchema = Joi.object({ termId: fields.termId.required(), kind: fields.kind.required() });

// GET /exams/clashes?termId=&kind=&status=
export const casesQuerySchema = Joi.object({
  termId: fields.termId,
  kind: Joi.string().valid(...CLASH_KINDS),
  status: Joi.string().valid(...CASE_STATUSES),
});

// POST /exams/clashes/:id/choice { planId, note? }
export const choiceSchema = Joi.object({
  planId: Joi.string().trim().max(200).required(),
  note: Joi.string().trim().max(500).allow(''),
});

// PATCH /exams/clashes/:id/decision
export const decisionSchema = Joi.object({
  decision: Joi.string().valid('approve', 'reject').required(),
  hall: Joi.string().trim().max(40).when('decision', { is: 'approve', then: Joi.required(), otherwise: Joi.optional().allow('') }),
  firstCourseCode: Joi.string().trim().uppercase().max(20).when('decision', { is: 'approve', then: Joi.required(), otherwise: Joi.optional().allow('') }),
  note: Joi.string().trim().max(500).allow(''),
});

// GET /exams/timetable?termId=&studentId=  (studentId: staff and advisors; students see their own)
export const timetableQuerySchema = Joi.object({ termId: fields.termId.required(), studentId: objectId });

export const idParamSchema = Joi.object({ id: objectId.required() });
