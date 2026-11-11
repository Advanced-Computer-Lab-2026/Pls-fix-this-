// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';
import { MAX_NOTE_LENGTH } from './slot-changes.rules.js';

// A MongoDB id: 24 hex characters
const objectId = Joi.string().hex().length(24);

// req 40 — POST /slot-change-requests: the slot to change and an optional preference note.
// The course and component type are looked up from the slot, so the student never sends them.
export const createSlotChangeSchema = Joi.object({
  slotId: objectId.required(),
  preferenceNote: Joi.string().trim().max(MAX_NOTE_LENGTH).allow(''),
});

// :id of a slot-change request (req 42)
export const slotChangeIdParamSchema = Joi.object({
  id: objectId.required(),
});
