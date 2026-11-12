// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

// req 35 — POST /swap-requests: one or more desired groups
// (tutorial group ids from GET /schedules/me/swap-groups, req 34)
export const createSwapRequestSchema = Joi.object({
  desiredGroupIds: Joi.array().items(objectId).min(1).unique().required(),
});

// :id of a swap request (req 39)
export const swapIdParamSchema = Joi.object({
  id: objectId.required(),
});
