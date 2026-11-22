// Validation: checks the shape of request params and body
import Joi from 'joi';
import { CHECKOUT_PURPOSES } from './gateway.rules.js';

const objectId = Joi.string().hex().length(24).messages({
  'string.hex': '{#label} must be a valid id',
  'string.length': '{#label} must be a valid id',
});

const reference = Joi.string().trim().pattern(/^PAY-\d+$/).messages({
  'string.pattern.base': 'reference must look like PAY-000001',
});

export const checkoutParamSchema = Joi.object({
  reference: reference.required(),
});

// Only the amount and what it is for. Card details are sent only when paying (completeCheckoutSchema):
// unknown keys are stripped by the validate middleware before the controller runs.
export const createCheckoutSchema = Joi.object({
  purpose: Joi.string()
    .valid(...CHECKOUT_PURPOSES)
    .required(),
  // Whole piasters; the limits per purpose are business rules (gateway.rules.js). A bill's amount is
  // its total, so the browser does not choose it.
  amount: Joi.number()
    .integer()
    .min(1)
    .when('purpose', { is: 'wallet_top_up', then: Joi.required(), otherwise: Joi.forbidden() }),
  // The bill an extra-hours checkout pays (req 91)
  financialRecordId: objectId.when('purpose', {
    is: 'extra_hours',
    then: Joi.required(),
    otherwise: Joi.forbidden(),
  }),
  retryOf: reference,
});

// Card fields. The messages never repeat the value, so an error cannot echo card data back.
const cardField = (pattern, what) =>
  Joi.string()
    .trim()
    .pattern(pattern)
    .required()
    .messages({ 'string.pattern.base': `${what} is not valid`, 'any.required': `${what} is required`, 'string.empty': `${what} is required` });

export const completeCheckoutSchema = Joi.object({
  card: Joi.object({
    number: cardField(/^\d{12,19}$/, 'The card number'),
    name: Joi.string().trim().max(26).required().messages({
      'any.required': 'The card holder is required',
      'string.empty': 'The card holder is required',
      'string.max': 'The card holder is too long',
    }),
    month: cardField(/^(0[1-9]|1[0-2])$/, 'The expiry month'),
    year: cardField(/^\d{4}$/, 'The expiry year'),
    cvv: cardField(/^\d{3,4}$/, 'The security code'),
  })
    .required()
    .messages({ 'any.required': 'The card details are required' }),
});
