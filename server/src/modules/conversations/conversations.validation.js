// Validation: advisor chat input
import Joi from 'joi';
import { MAX_MESSAGE_LENGTH } from './conversations.rules.js';

const objectId = Joi.string().hex().length(24).messages({ 'string.length': '{{#label}} must be a valid id', 'string.hex': '{{#label}} must be a valid id' });

// POST /conversations: who to chat with. A student sends nothing (their current advisor); an
// advisor names the student by account id (userId) or GUC student ID (studentId, e.g. 58-1234)
export const openSchema = Joi.object({
  userId: objectId,
  studentId: Joi.string().trim().max(20),
}).oxor('userId', 'studentId');

// POST /:id/messages, PATCH /:id/messages/:messageId
export const messageSchema = Joi.object({
  body: Joi.string().trim().min(1).max(MAX_MESSAGE_LENGTH).required().messages({
    'string.empty': 'A message cannot be empty',
    'string.max': `A message can be at most ${MAX_MESSAGE_LENGTH} characters`,
  }),
});

// GET /:id/messages: a page ending before a date (the newest page without it)
export const messagesQuerySchema = Joi.object({
  before: Joi.date().iso(),
  limit: Joi.number().integer().min(1).max(100).default(50),
});

export const idParamsSchema = Joi.object({ id: objectId.required() });
export const messageParamsSchema = Joi.object({ id: objectId.required(), messageId: objectId.required() });
