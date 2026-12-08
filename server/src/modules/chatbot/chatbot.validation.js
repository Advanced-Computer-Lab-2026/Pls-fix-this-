// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';
import { MAX_MESSAGE_LENGTH, MAX_PAGE_PATH_LENGTH } from './chatbot.rules.js';

// POST /chatbot/messages: the student's question, and the page they asked it from (so "what does
// this button do?" can be answered about the page on screen). The page is only a hint for the
// assistant; it grants nothing.
export const sendMessageSchema = Joi.object({
  message: Joi.string().trim().min(1).max(MAX_MESSAGE_LENGTH).required(),
  pagePath: Joi.string()
    .trim()
    .max(MAX_PAGE_PATH_LENGTH)
    .pattern(/^\/[^\s]*$/)
    .messages({ 'string.pattern.base': 'pagePath must be a path that starts with /' }),
});
