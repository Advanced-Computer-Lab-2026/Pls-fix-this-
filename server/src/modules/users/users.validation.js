import Joi from 'joi';

export const updateStatusSchema = Joi.object({
  isActive: Joi.boolean().required()
});