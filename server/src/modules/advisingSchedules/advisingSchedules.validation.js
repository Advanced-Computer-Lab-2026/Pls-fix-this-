// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

export const studentIdParamSchema = Joi.object({
  studentId: objectId.required(),
});

// POST /students/:studentId/draft-schedule — req 62
export const openDraftScheduleSchema = Joi.object({
  termId: objectId.required(),
});

// POST /students/:studentId/draft-schedule/save — req 74, and .../ready — req 80: the term of the draft
export const saveDraftSchema = Joi.object({
  termId: objectId.required(),
});
export const markReadySchema = saveDraftSchema;

// POST /students/:studentId/draft-schedule/courses — req 71: the term and the picked offering
export const addCourseSchema = Joi.object({
  termId: objectId.required(),
  offeringId: objectId.required(),
});

// DELETE /students/:studentId/draft-schedule/courses/:courseId?termId= — req 72
export const draftCourseParamSchema = Joi.object({
  studentId: objectId.required(),
  courseId: objectId.required(),
});

// ?termId= : a DELETE has no body, so the term comes in the query
export const termQuerySchema = Joi.object({
  termId: objectId.required(),
});
