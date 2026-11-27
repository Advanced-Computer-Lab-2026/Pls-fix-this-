// Validation: checks the shape of request params, query and body
// Only types, required fields and formats. Never touches the database.
import Joi from 'joi';
import { SLOT_TYPES, DAYS, OFFERING_STATUSES } from './courseOfferings.rules.js';
import { MAJORS } from '../courses/courses.rules.js';
import { code } from '../courses/courses.validation.js';
import { TIME_PATTERN } from '../../core/utils/time.js';
// Req 24: the term seasons (Winter, Spring, Summer Round 1, Summer Round 2)
import { SEASONS as TERM_SEASONS } from '../academicTerms/academicTerms.rules.js';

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
  // Tutorials and labs: which major the section is for. Needed when the offering is open to several
  // majors (checked in the rules, which know the offering's majors); never on a lecture, which is shared.
  major: Joi.string()
    .valid(...MAJORS)
    .when('type', { is: 'Lecture', then: Joi.forbidden().messages({ 'any.unknown': 'A lecture is shared by the majors and has no major of its own' }) }),
  day: Joi.string().valid(...DAYS).required(),
  startTime: time.required(),
  endTime: time.required(),
  room: Joi.string().trim().uppercase().min(1).max(20).required(),
  // Every slot is taught by someone: one of the offering's instructorIds (checked in the rules)
  instructorId: objectId.required().messages({ 'any.required': 'Every slot needs an instructor ({{#label}} is missing)' }),
  maxCapacity: Joi.number().integer().min(0).required(),
  // Rejected with a clear message, not silently dropped (the same as in update slot)
  assignedCount: Joi.any().forbidden().messages({
    'any.unknown': "assignedCount can't be set (only assigning students changes it)",
  }),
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

// GET /term-slots?termId=...: the term's slots, for the slot planner of the New offering form
export const termSlotsQuerySchema = Joi.object({ termId: objectId.required() });

// GET /group-structure?termId=&semester=&majors=CSEN,DMET&courseCode=: the groups each major must have
export const groupStructureQuerySchema = Joi.object({
  termId: objectId.required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  majors: Joi.string().trim().pattern(new RegExp(`^(${MAJORS.join('|')})(,(${MAJORS.join('|')}))*$`)).required()
    .messages({ 'string.pattern.base': '{{#label}} must be majors separated by commas, e.g. "CSEN,DMET"' }),
  courseCode: code,
});

// GET /semester-groups?termId=&major=&semester=: the courses a new tutorial group goes into
const semesterGroupFields = {
  termId: objectId.required(),
  major: Joi.string().valid(...MAJORS).required(),
  semester: Joi.number().integer().min(1).max(10).required(),
};
export const semesterGroupsQuerySchema = Joi.object(semesterGroupFields);

// POST /add-group: one new tutorial group for every core course of a major's semester, saved together.
// It joins an existing lecture group (withGroup: one of that lecture group's groups) or starts a new
// one (newLectureGroup: its number; each course then also gets that lecture's meetings)
const groupMeeting = Joi.object({
  type: Joi.string().valid('Lecture', 'Tutorial', 'Lab').required(),
  day: Joi.string().valid(...DAYS).required(),
  startTime: time.required(),
  endTime: time.required(),
  room: Joi.string().trim().min(1).max(30).required(),
  instructorId: objectId.required(),
  maxCapacity: Joi.number().integer().min(0).required(),
});
export const addGroupSchema = Joi.object({
  ...semesterGroupFields,
  withGroup: Joi.number().integer().min(1),
  newLectureGroup: Joi.number().integer().min(1),
  groupNumber: Joi.number().integer().min(1).required(),
  offerings: Joi.array()
    .items(Joi.object({ offeringId: objectId.required(), slots: Joi.array().items(groupMeeting).min(1).required() }))
    .min(1)
    .unique((a, b) => a.offeringId === b.offeringId)
    .required(),
})
  .xor('withGroup', 'newLectureGroup')
  .messages({
    'object.missing': 'Give withGroup (the lecture group the new group joins) or newLectureGroup (a new lecture group)',
    'object.xor': 'Give withGroup or newLectureGroup, not both',
  });

// POST /remove-group: one tutorial group taken out of every course of a major's semester
export const removeGroupSchema = Joi.object({ ...semesterGroupFields, groupNumber: Joi.number().integer().min(1).required() });

// GET /:id
export const offeringIdSchema = Joi.object({ id: objectId.required() });

// DELETE /:id/slots/:slotId
export const slotParamsSchema = Joi.object({ id: objectId.required(), slotId: objectId.required() });

// --- Adjusting an offering to its course's hours ---

// POST /:id/slots: one new weekly meeting, same shape as a slot in create offering
export const addSlotSchema = slot;

// ?lectureHours=&tutorialHours=&labHours= on the adjust endpoints: hours the course is about to get.
// The offering is checked against them in place of the course's stored hours (all optional)
const proposedHour = Joi.number().integer().min(0).max(12);
const proposedHoursFields = { lectureHours: proposedHour, tutorialHours: proposedHour, labHours: proposedHour };
export const proposedHoursQuerySchema = Joi.object(proposedHoursFields);

// GET /:id/slot-options: where can a new meeting of this group go?
// room / instructorId (optional) are also checked when given; lectureGroup is needed for a new
// tutorial/lab group (for an existing group it's taken from the group's other meetings)
export const slotOptionsQuerySchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1).required(),
  lectureGroup: Joi.number().integer().min(1),
  // tutorials and labs of an offering for several majors: which major's section, so the semester's
  // groups of that major are checked (left out: the offering's only major)
  major: Joi.string().valid(...MAJORS),
  room: Joi.string().trim().uppercase().min(1).max(20),
  instructorId: objectId,
  ...proposedHoursFields,
});

// --- Req 25: update ---

// Fields that identify a slot or are set by the system: rejected with a clear message, not silently dropped
const cannotChange = (what) => Joi.any().forbidden().messages({ 'any.unknown': `${what} can't be changed` });

// PATCH /:id/slots/:slotId: any of these, at least one. startTime and endTime go together (a GUC slot).
// instructorId replaces the slot's instructor; a slot cannot be left without one.
export const updateSlotSchema = Joi.object({
  day: Joi.string().valid(...DAYS),
  startTime: time,
  endTime: time,
  room: Joi.string().trim().uppercase().min(1).max(20),
  instructorId: objectId.messages({ 'string.base': 'A slot needs an instructor: choose another one instead of removing it' }),
  maxCapacity: Joi.number().integer().min(0),
  lectureGroup: Joi.number().integer().min(1),
  major: Joi.string().valid(...MAJORS), // tutorials and labs: the major the section is for
  type: cannotChange('A slot\'s type (delete it and add a new slot instead)'),
  groupNumber: cannotChange('A slot\'s group number (delete it and add a new slot instead)'),
  assignedCount: cannotChange('assignedCount (only assigning students changes it)'),
})
  .and('startTime', 'endTime')
  .min(1);

// PATCH /:id: the offering's instructors and/or eligible groups (same rules as create), at least one
export const updateOfferingSchema = Joi.object({
  instructorIds: createOfferingSchema.extract('instructorIds').optional(),
  eligibleGroups: createOfferingSchema.extract('eligibleGroups').optional(),
  courseCode: cannotChange('The course (delete the offering and create a new one instead)'),
  termId: cannotChange('The term (delete the offering and create a new one instead)'),
  status: cannotChange('The status (publishing is done with PATCH /api/offerings/:id/status)'),
  slots: cannotChange('Slots (use the slot endpoints)'),
}).min(1);

// POST /:id/reduce-meetings: remove the extra weekly meetings automatically
// (one group, or every group of the type when groupNumber is left out)
export const reduceMeetingsSchema = Joi.object({
  type: Joi.string().valid(...SLOT_TYPES).required(),
  groupNumber: Joi.number().integer().min(1),
});

// --- Req 24: duplicate offerings into another term ---

// POST /duplicate: the source term by academic year + season, the target term by id.
// dryRun: true only lists what would be copied, skipped and flagged, without saving.
export const duplicateOfferingsSchema = Joi.object({
  sourceAcademicYear: Joi.string().trim().pattern(/^\d{4}\/\d{4}$/).required().messages({
    'string.pattern.base': '{{#label}} must look like "2025/2026"',
  }),
  sourceSeason: Joi.string().valid(...TERM_SEASONS).required(),
  targetTermId: objectId.required(),
  dryRun: Joi.boolean().default(false),
});

// --- One course for several semesters at once ---

// POST /multi-semester: the course, term and instructors once, then one part per semester with its
// eligible groups and slots (same shapes as create offering). Each part becomes its own offering.
export const createMultiSemesterSchema = Joi.object({
  courseCode: createOfferingSchema.extract('courseCode'),
  termId: createOfferingSchema.extract('termId'),
  instructorIds: createOfferingSchema.extract('instructorIds'),
  parts: Joi.array()
    .items(
      Joi.object({
        eligibleGroups: createOfferingSchema.extract('eligibleGroups'),
        slots: createOfferingSchema.extract('slots'),
      })
    )
    .min(2)
    .required()
    .messages({ 'array.min': 'Give at least two semesters in {{#label}}; a course for one semester is a normal offering' }),
});
