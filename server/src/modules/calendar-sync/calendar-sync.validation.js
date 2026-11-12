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

// GET /calendar/google/callback — sent by Google, not by our client. Google adds other parameters
// (scope, authuser, prompt, …); they are stripped. error is set when the student clicks "Cancel".
export const callbackQuerySchema = Joi.object({
  state: Joi.string().max(200),
  code: Joi.string().max(2048),
  error: Joi.string().max(200),
});
