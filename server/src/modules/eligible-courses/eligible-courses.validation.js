// Validation: checks the shape of request params and query (Joi). No database here.
import Joi from 'joi';
// Req 75: course codes are checked and tidied the same way as in the courses module
import { code as courseCode } from '../courses/courses.validation.js';

// :studentId is the university ID, e.g. 58-1001 or 64-12345 (the same format as the advising routes)
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});

// ?termId= : the term the student's schedule is being built for
export const eligibleCoursesQuerySchema = Joi.object({
  termId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
});

// Req 75 — GET /:studentId/slots?termId=&courseCode= : the chosen course, in any case and spacing
// ("csen501" is read as "CSEN 501", the same as everywhere else courses are named)
export const courseSlotsQuerySchema = eligibleCoursesQuerySchema.keys({
  courseCode: courseCode.required(),
});

// Req 76 — POST /:studentId/assignments: the course and the slots (weekly meetings) to assign,
// as shown by req 75's slots view. Partial is allowed (e.g. only the lecture).
export const assignSlotsSchema = Joi.object({
  termId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
  courseCode: courseCode.required(),
  slotIds: Joi.array()
    .items(Joi.string().hex().length(24).messages({ 'string.hex': 'each slot id must be a valid id', 'string.length': 'each slot id must be a valid id' }))
    .min(1)
    .unique()
    .required(),
});

// Req 77 — PATCH /:studentId/assignments: give up fromSlotIds and take toSlotIds (same course, any type)
const slotIdList = Joi.array()
  .items(Joi.string().hex().length(24).messages({ 'string.hex': 'each slot id must be a valid id', 'string.length': 'each slot id must be a valid id' }))
  .min(1)
  .unique();
export const changeSlotsSchema = Joi.object({
  termId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
  courseCode: courseCode.required(),
  fromSlotIds: slotIdList.required(),
  toSlotIds: slotIdList.required(),
});

// Req 78 — POST /:studentId/assignments/remove: the slots to remove, or none for the whole course
export const removeSlotsSchema = Joi.object({
  termId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
  courseCode: courseCode.required(),
  slotIds: slotIdList, // optional: left out = every slot of the course
});
