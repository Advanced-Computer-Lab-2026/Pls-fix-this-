// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';
import { MAX_MESSAGE_LENGTH, MAX_PAGE_PATH_LENGTH } from './chatbot.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

// POST /chatbot/messages: the student's question, the page they asked it from (so "what does this
// button do?" can be answered about the page on screen) and the chat it belongs to (none for the
// first question of a new chat). The page is only a hint for the assistant; it grants nothing.
export const sendMessageSchema = Joi.object({
  message: Joi.string().trim().min(1).max(MAX_MESSAGE_LENGTH).required(),
  pagePath: Joi.string()
    .trim()
    .max(MAX_PAGE_PATH_LENGTH)
    .pattern(/^\/[^\s]*$/)
    .messages({ 'string.pattern.base': 'pagePath must be a path that starts with /' }),
  chatId: objectId,
});

// GET and DELETE /chatbot/chats/:chatId
export const chatParamsSchema = Joi.object({ chatId: objectId.required() });
