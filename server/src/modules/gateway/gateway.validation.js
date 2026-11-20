// Validation: checks the shape of request params and body
import Joi from 'joi';
import { CHECKOUT_PURPOSES, SANDBOX_OUTCOMES } from './gateway.rules.js';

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

// Only the amount and what it is for. Card details are never part of any request: unknown keys
// are stripped by the validate middleware before the controller runs.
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

export const completeCheckoutSchema = Joi.object({
  outcome: Joi.string()
    .valid(...SANDBOX_OUTCOMES)
    .required(),
});
