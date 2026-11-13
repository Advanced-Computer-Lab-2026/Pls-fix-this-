// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);
const slotIds = Joi.array().items(objectId).min(1).unique();

// ---------- params / query ----------

export const studentIdParamSchema = Joi.object({
  studentId: objectId.required(),
});

export const idParamSchema = Joi.object({
  id: objectId.required(),
});

// e.g. "CSEN 102" (sent URL-encoded as CSEN%20102)
export const courseCodeParamSchema = Joi.object({
  courseCode: Joi.string().trim().max(20).required(),
});

// ?termId= is optional; without it the latest schedule is used
export const termQuerySchema = Joi.object({
  termId: objectId,
});

// GET /slots/available — the slots a template for this term, major and semester may use
export const availableSlotsQuerySchema = Joi.object({
  termId: objectId.required(),
  major: Joi.string().valid('CSEN', 'DMET').required(),
  semester: Joi.number().integer().min(1).max(10).required(),
  type: Joi.string().valid('Lecture', 'Tutorial', 'Lab'),
});

// GET /template-groups/free-periods — major and semester narrow the list
export const freePeriodsQuerySchema = Joi.object({
  termId: objectId.required(),
  major: Joi.string().valid('CSEN', 'DMET'),
  semester: Joi.number().integer().min(1).max(10),
});

// GET /slots/:id/move-options — the new time is optional, but its three parts go together
const time = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/);
export const slotMoveQuerySchema = Joi.object({
  day: Joi.string().valid('Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'),
  startTime: time,
  endTime: time,
}).and('day', 'startTime', 'endTime');

// ---------- Reqs 28, 29: lecture groups ----------

const lectureGroupFields = {
  termId: objectId,
  major: Joi.string().valid('CSEN', 'DMET'),
  semester: Joi.number().integer().min(1).max(10),
  lectureGroupNum: Joi.number().integer().min(1),
  slotIds,
};

// POST /lecture-groups
export const createLectureGroupSchema = Joi.object({
  ...lectureGroupFields,
  termId: lectureGroupFields.termId.required(),
  major: lectureGroupFields.major.required(),
  semester: lectureGroupFields.semester.required(),
  lectureGroupNum: lectureGroupFields.lectureGroupNum.required(),
  slotIds: lectureGroupFields.slotIds.required(),
});

// PATCH /lecture-groups/:id — term, major and semester define the group, so only its number and slots change
export const updateLectureGroupSchema = Joi.object({
  lectureGroupNum: lectureGroupFields.lectureGroupNum,
  slotIds: lectureGroupFields.slotIds,
}).min(1);

// ---------- Reqs 28, 29: tutorial groups ----------

const tutorialGroupFields = {
  lectureGroupId: objectId,
  tutorialNum: Joi.number().integer().min(1),
  slotIds,
};

// POST /tutorial-groups
export const createTutorialGroupSchema = Joi.object({
  ...tutorialGroupFields,
  lectureGroupId: tutorialGroupFields.lectureGroupId.required(),
  tutorialNum: tutorialGroupFields.tutorialNum.required(),
  slotIds: tutorialGroupFields.slotIds.required(),
});

// PATCH /tutorial-groups/:id — the parent lecture group cannot change.
// status: Published makes the template usable for assigning students (req 30)
export const updateTutorialGroupSchema = Joi.object({
  tutorialNum: tutorialGroupFields.tutorialNum,
  slotIds: tutorialGroupFields.slotIds,
  status: Joi.string().valid('Draft', 'Published'),
}).min(1);

// ---------- Req 30: assign students ----------

// POST /schedules/assign
export const assignStudentsSchema = Joi.object({
  termId: objectId.required(),
  tutorialGroupId: objectId.required(),
  studentIds: Joi.array().items(objectId).min(1).unique().required(),
});



// POST /students/:studentId/draft-schedule — req 62
export const openDraftScheduleSchema = Joi.object({
  termId: objectId.required(),
});

// ---------- Req 82: reopen a processed schedule ----------

// PATCH /schedules/:id/reopen — a reason is required (spaces only count as empty)
export const reopenScheduleSchema = Joi.object({
  reason: Joi.string().trim().min(1).max(500).required(),
});
