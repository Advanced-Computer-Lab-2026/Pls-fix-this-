// Validation: checks the shape of request params and query (Joi). No database here.
import Joi from 'joi';

// :studentId is the university ID, e.g. 58-1001 or 64-12345 (the same format as the advising routes)
export const studentIdParamsSchema = Joi.object({
  studentId: Joi.string()
    .pattern(/^\d{2}-\d{4,5}$/)
    .required()
    .messages({ 'string.pattern.base': 'studentId must use the XX-XXXX format, for example 58-1001' }),
});

// ?termId= : the term the student's schedule is being built for
export const eligibleCoursesQuerySchema = Joi.object({
  termId: Joi.string().hex().length(24).required().messages({
    'string.hex': 'termId must be a valid id',
    'string.length': 'termId must be a valid id',
  }),
});
