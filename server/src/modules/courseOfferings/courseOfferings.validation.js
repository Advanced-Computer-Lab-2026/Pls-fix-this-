// Validation: checks the shape of request params, query and body
// Only types, required fields and formats. Never touches the database.
import Joi from 'joi';
import { SLOT_TYPES, DAYS, OFFERING_STATUSES } from './courseOfferings.rules.js';
import { MAJORS } from '../courses/courses.rules.js';
import { code } from '../courses/courses.validation.js';
import { TIME_PATTERN } from '../../core/utils/time.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{{#label}} must be a valid id',
  'string.length': '{{#label}} must be a valid id',
});

// "08:30" style, 24-hour
const time = Joi.string().pattern(TIME_PATTERN).messages({
  'string.pattern.base': '{{#label}} must be a time like "08:30"',
});

// One weekly meeting of a lecture, tutorial or lab group. assignedCount is not accepted: only the system sets it.
const slot = Joi.object({
  type: Joi.string().valid(...SLOT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  // Tutorials and labs: which lecture group they belong to. Required on them, not allowed on lectures.
  // (Whether it must match one of the offering's lectures is checked in the rules.)
  lectureGroup: Joi.number()
    .integer()
    .min(1)
    .when('type', { is: 'Lecture', then: Joi.forbidden(), otherwise: Joi.required() }),
  day: Joi.string().valid(...DAYS).required(),
  startTime: time.required(),
  endTime: time.required(),
  room: Joi.string().trim().uppercase().min(1).max(20).required(),
  instructorId: objectId, // optional; must be one of the offering's instructorIds
  maxCapacity: Joi.number().integer().min(0).required(),
});

export const createOfferingSchema = Joi.object({
  // Same format as create course: "csen401" -> "CSEN 401"
  courseCode: code.required(),
  termId: objectId.required(),

  // Seeded instructor ids; at least one, no repeats
  instructorIds: Joi.array().items(objectId).min(1).unique().required(),

  // At least one group, and each (major, semester) pair only once
  eligibleGroups: Joi.array()
    .items(
      Joi.object({
        major: Joi.string().valid(...MAJORS).required(),
        semester: Joi.number().integer().min(1).max(10).required(),
      })
    )
    .min(1)
    .unique((a, b) => a.major === b.major && a.semester === b.semester)
    .required(),

  // The lecture, tutorial and lab groups, created together with the offering
  slots: Joi.array().items(slot).min(1).required(),
});

// GET /?termId=...&status=... : the term is required (offerings are always viewed per term)
export const listOfferingsQuerySchema = Joi.object({
  termId: objectId.required(),
  status: Joi.string().valid(...OFFERING_STATUSES), // optional: only draft / only published
});

// GET /:id
export const offeringIdSchema = Joi.object({ id: objectId.required() });

// DELETE /:id/slots/:slotId
export const slotParamsSchema = Joi.object({ id: objectId.required(), slotId: objectId.required() });
