// Validation: checks the shape of request params and body
import Joi from 'joi';
import { CHECKOUT_PURPOSES, SANDBOX_OUTCOMES } from './gateway.rules.js';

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
  // Whole piasters; the limits per purpose are business rules (gateway.rules.js)
  amount: Joi.number().integer().min(1).required(),
  retryOf: reference,
});

export const completeCheckoutSchema = Joi.object({
  outcome: Joi.string()
    .valid(...SANDBOX_OUTCOMES)
    .required(),
});
