// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';

const objectId = Joi.string().hex().length(24);

// POST /calendar/google/connect and /calendar/google/sync
export const termBodySchema = Joi.object({
  termId: objectId.required(),
});

// GET /calendar/google/status?termId=
export const statusQuerySchema = Joi.object({
  termId: objectId,
});

// ---------- The assistant's input (chatbot tools re-check what the model sends with these) ----------

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const fields = {
  date: Joi.string().pattern(DATE).messages({ 'string.pattern.base': '{#label} must be a date like 2026-12-15' }),
  time: Joi.string().pattern(TIME).messages({ 'string.pattern.base': '{#label} must be a time like 14:30 (24-hour)' }),
  title: Joi.string().trim().min(1).max(120),
  location: Joi.string().trim().max(120).allow(''),
  notes: Joi.string().trim().max(500).allow(''),
};

// The days to read the student's Google events for, both included
export const eventsRangeSchema = Joi.object({
  from: fields.date.required(),
  to: fields.date.required(),
});

// A one-time event to add to the "GUC Schedule" calendar
export const newEventSchema = Joi.object({
  title: fields.title.required(),
  date: fields.date.required(),
  startTime: fields.time.required(),
  endTime: fields.time.required(),
  location: fields.location,
  notes: fields.notes,
});

// GET /calendar/google/callback — sent by Google, not by our client. Google adds other parameters
// (scope, authuser, prompt, …); they are stripped. error is set when the student clicks "Cancel".
export const callbackQuerySchema = Joi.object({
  state: Joi.string().max(200),
  code: Joi.string().max(2048),
  error: Joi.string().max(200),
});
