// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

// req 35 — POST /swap-requests: one or more desired groups
// (tutorial group ids from GET /schedules/me/swap-groups, req 34)
export const createSwapRequestSchema = Joi.object({
  desiredGroupIds: Joi.array().items(objectId).min(1).unique().required(),
});

// req 37 — POST /swap-requests/:id/complete: an optional confirm (needed when completing it closes
// the student's own open request for other groups); no body is the same as {}
export const completeSwapSchema = Joi.object({
  confirm: Joi.boolean(),
}).default({});

// :id of a swap request (reqs 37, 39)
export const swapIdParamSchema = Joi.object({
  id: objectId.required(),
});

// Double swap — POST /swap-requests/double: the two requests of a path, in order, and the same
// optional confirm as req 37
export const doubleSwapSchema = Joi.object({
  firstRequestId: objectId.required(),
  secondRequestId: objectId.required(),
  confirm: Joi.boolean(),
});
