// Validation: checks the shape of request bodies (Joi). No database here.
import Joi from 'joi';
import { OFFERING_STATUSES } from './publishing.rules.js';

// Req 27 — :offeringId must be a MongoDB id (24 hex characters)
export const offeringIdParamSchema = Joi.object({
  offeringId: Joi.string().hex().length(24).required(),
});

// Req 27 — PATCH /offerings/:offeringId/status
export const setOfferingStatusSchema = Joi.object({
  status: Joi.string().valid(...OFFERING_STATUSES).required(),
});
