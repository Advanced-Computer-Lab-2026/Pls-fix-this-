// Validation: checks the shape of request input (Joi). No database here.
import Joi from 'joi';
import { MAX_MESSAGE_LENGTH, MAX_PAGE_PATH_LENGTH } from './chatbot.rules.js';
import { MAX_MESSAGE_LENGTH as MAX_ADVISOR_MESSAGE_LENGTH } from '../conversations/conversations.rules.js';
import { CLASH_KINDS, CASE_STATUSES } from '../exams/exams.rules.js';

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

// POST /chatbot/actions/:actionId/confirm and /dismiss
export const actionParamsSchema = Joi.object({ actionId: objectId.required() });

// POST /chatbot/actions/:actionId/confirm: a draft message to the advisor may have been edited on the
// card before Send (the text sent is this one); a booking has no input
export const confirmActionSchema = Joi.object({
  body: Joi.string().trim().min(1).max(MAX_ADVISOR_MESSAGE_LENGTH).messages({
    'string.empty': 'A message cannot be empty',
    'string.max': `A message can be at most ${MAX_ADVISOR_MESSAGE_LENGTH} characters`,
  }),
});

// ---------- The exam tools' input (tools/exams.tools.js): the model may send anything ----------
const courseCode = Joi.string().trim().min(2).max(20);

// propose_exams_to_calendar: which exams (all published ones from today on when nothing is given)
export const examsToCalendarSchema = Joi.object({
  kinds: Joi.array().items(Joi.string().valid(...CLASH_KINDS)).unique().max(CLASH_KINDS.length),
  courseCodes: Joi.array().items(courseCode).unique().max(15),
});

// get_my_exam_clashes
export const examClashesQuerySchema = Joi.object({ status: Joi.string().valid(...CASE_STATUSES) });

// A clash named by its kind and one of its courses (get_exam_clash_options, propose_exam_clash_withdraw)
export const clashRefSchema = Joi.object({
  kind: Joi.string().valid(...CLASH_KINDS).required(),
  courseCode: courseCode.required(),
});

// propose_exam_clash_choice: the option named by the courses it moves ([] = back-to-back)
export const clashChoiceSchema = clashRefSchema.keys({
  moveCourses: Joi.array().items(courseCode).unique().max(3).required(),
  note: Joi.string().trim().max(500).allow(''),
});
