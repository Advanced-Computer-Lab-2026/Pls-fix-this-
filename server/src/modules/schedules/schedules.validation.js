// Validation: checks the shape of request bodies (Joi). No database here.
import Joi from 'joi';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

// Req 28 — POST /lecture-groups
export const createLectureGroupSchema = Joi.object({
  termId: objectId.required(),
  major: Joi.string().valid('CS', 'DMET').required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  lectureGroupNum: Joi.number().integer().min(1).required(),
  slotIds: Joi.array().items(objectId).min(1).unique().required(),
});
