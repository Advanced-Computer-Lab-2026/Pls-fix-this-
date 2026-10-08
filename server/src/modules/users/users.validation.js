import Joi from 'joi';
import { ROLES } from './user.model.js';

// Express leaves req.body undefined when no JSON was sent; required() turns that into a 400
export const updateStatusSchema = Joi.object({
  isActive: Joi.boolean().required()
}).required().label('body');

// Req 10: the administrator's account list (GET /api/users)
export const listUsersQuerySchema = Joi.object({
  search: Joi.string().trim().allow('').max(100),
  role: Joi.string().valid(...ROLES),
  accountStatus: Joi.string().valid('active', 'inactive'),
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
});
