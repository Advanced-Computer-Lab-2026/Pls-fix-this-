// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';
import { MAX_NOTE_LENGTH } from './slot-changes.rules.js';
// req 43
import { SLOT_CHANGE_STATUSES } from './slot-changes.rules.js';
// req 48
import { DECISIONS } from './slot-changes.rules.js';
// req 45: course codes are checked and tidied the same way as in the courses module ("csen401" -> "CSEN 401")
import { code as courseCode } from '../courses/courses.validation.js';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

// req 40 — POST /slot-change-requests: the slot to change and an optional preference note.
// The course and component type are looked up from the slot, so the student never sends them.
export const createSlotChangeSchema = Joi.object({
  slotId: objectId.required(),
  preferenceNote: Joi.string().trim().max(MAX_NOTE_LENGTH).allow(''),
});

// reqs 43-45 — GET /slot-change-requests: optional search and filters (none means every request
// the user may see). All of them together narrow the list (AND).
export const listSlotChangesQuerySchema = Joi.object({
  // req 43 / 45: request status, and the term
  status: Joi.string().valid(...SLOT_CHANGE_STATUSES),
  termId: objectId.messages({ 'string.hex': 'termId must be a valid id', 'string.length': 'termId must be a valid id' }),
  // req 44: a student ID, part of a student's name, or a course code ("58-1001", "sara", "csen 401")
  // (an empty search box means no search)
  search: Joi.string().trim().max(100).allow(''),
  // req 45: the student's assigned Advisor, the course, and the submission date range (inclusive)
  advisorId: objectId.messages({ 'string.hex': 'advisorId must be a valid id', 'string.length': 'advisorId must be a valid id' }),
  courseCode,
  from: Joi.date().iso().messages({ 'date.format': 'from must be a date, for example 2026-11-01' }),
  to: Joi.date().iso().min(Joi.ref('from')).messages({
    'date.format': 'to must be a date, for example 2026-11-30',
    'date.min': 'to must be on or after from',
  }),
});

// :id of a slot-change request (req 42)
export const slotChangeIdParamSchema = Joi.object({
  id: objectId.required(),
});

// req 48 — PATCH /slot-change-requests/:id/decision: approve with the replacement slot (one of req 47's
// alternatives), or reject; an optional note for the student either way
export const decisionSchema = Joi.object({
  decision: Joi.string().valid(...DECISIONS).required(),
  approvedSlotId: Joi.when('decision', {
    is: 'Approved',
    then: objectId.required().messages({
      'any.required': 'Choose the replacement slot to approve',
      'string.hex': 'approvedSlotId must be a valid id',
      'string.length': 'approvedSlotId must be a valid id',
    }),
    otherwise: Joi.any().strip(),
  }),
  responseNote: Joi.string().trim().max(MAX_NOTE_LENGTH).allow(''),
});
