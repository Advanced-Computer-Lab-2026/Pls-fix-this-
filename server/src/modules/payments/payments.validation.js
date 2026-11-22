// Validation: checks the shape of request params, query and body
import Joi from 'joi';
import { FINANCIAL_RECORD_STATUSES, SETTLEMENT_OPTIONS } from './payments.rules.js';

export const listFinancialRecordsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().trim().max(100).allow(''),
  status: Joi.string().valid(...FINANCIAL_RECORD_STATUSES).allow(''),
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTIONS).allow(''),
  startDate: Joi.string().trim().allow(''),
  endDate: Joi.string().trim().allow(''),
  dateFrom: Joi.string().trim().allow(''),
  dateTo: Joi.string().trim().allow(''),
});

export const exportFinancialRecordsQuerySchema = Joi.object({
  search: Joi.string().trim().max(100).allow(''),
  status: Joi.string().valid(...FINANCIAL_RECORD_STATUSES).allow(''),
  settlementOption: Joi.string().valid(...SETTLEMENT_OPTIONS).allow(''),
  startDate: Joi.string().trim().allow(''),
  endDate: Joi.string().trim().allow(''),
  dateFrom: Joi.string().trim().allow(''),
  dateTo: Joi.string().trim().allow(''),
});

export const recordIdParamSchema = Joi.object({
  id: Joi.string().trim().required(),
});

export const chooseSettlementOptionSchema = Joi.object({
  settlementOption: Joi.string()
    .valid(...SETTLEMENT_OPTIONS)
    .required()
    .messages({
      'any.only': 'settlementOption must be either pay_now or next_installment',
      'any.required': 'settlementOption is required',
    }),
});

// Req 102: why the bill is refunded or its deferred charge cancelled (kept in every history and sent to the student)
export const reversalSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(500).required().messages({
    'any.required': 'reason is required',
    'string.empty': 'reason is required',
    'string.min': 'reason must be at least 3 characters',
  }),
});
