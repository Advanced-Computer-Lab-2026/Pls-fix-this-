// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import {
  GUC_EMAIL,
  OTP_CODE,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  PASSWORD_REQUIREMENTS,
} from './auth.rules.js';

// Joi's own wording says "characters", which is wrong for letters that take more than one byte
const tooLong = { 'string.max': '{{#label}} must be at most {{#limit}} bytes long' };

const fields = {
  email: Joi.string().trim().lowercase().pattern(GUC_EMAIL).messages({
    'string.pattern.base': 'email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)',
  }),
  // Not trimmed: spaces can be part of a password
  password: Joi.string().max(PASSWORD_MAX_BYTES, 'utf8').messages(tooLong),
  code: Joi.string().trim().pattern(OTP_CODE).messages({
    'string.pattern.base': 'code must be the 6-digit code from the email',
  }),
  resetToken: Joi.string().max(256),
  // The message names what is missing; Joi's own would repeat the password back to the client
  newPassword: PASSWORD_REQUIREMENTS.reduce(
    (schema, { name, pattern }) => schema.pattern(pattern, name),
    Joi.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_BYTES, 'utf8')
  ).messages({ 'string.pattern.name': '{{#label}} must contain {{#name}}', ...tooLong }),
};

// Express leaves req.body undefined when no JSON was sent; required() turns that into a 400
const body = (keys) => Joi.object(keys).required().label('body');

export const loginSchema = body({
  email: fields.email.required(),
  password: fields.password.required(),
});

export const passwordResetRequestSchema = body({
  email: fields.email.required(),
});

export const passwordResetVerifySchema = body({
  email: fields.email.required(),
  code: fields.code.required(),
});

export const passwordResetConfirmSchema = body({
  resetToken: fields.resetToken.required(),
  newPassword: fields.newPassword.required(),
});
