// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import { GUC_EMAIL } from './auth.rules.js';

export const loginSchema = Joi.object({
  email: Joi.string().trim().lowercase().pattern(GUC_EMAIL).required().messages({
    'string.pattern.base': 'email must be a GUC email (@guc.edu.eg or @student.guc.edu.eg)',
  }),
  // Not trimmed: spaces can be part of a password
  password: Joi.string().max(128).required(),
})
  // Express leaves req.body undefined when no JSON was sent; this turns that into a 400
  .required()
  .label('body');
