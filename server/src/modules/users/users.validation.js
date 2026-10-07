import Joi from 'joi';

// Express leaves req.body undefined when no JSON was sent; required() turns that into a 400
export const updateStatusSchema = Joi.object({
  isActive: Joi.boolean().required()
}).required().label('body');
