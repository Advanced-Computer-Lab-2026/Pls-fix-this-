// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as controller from './payments.controller.js';
import {
  listFinancialRecordsQuerySchema,
  exportFinancialRecordsQuerySchema,
  recordIdParamSchema,
  chooseSettlementOptionSchema,
} from './payments.validation.js';

const router = Router();

router.use(auth);

// Student extra-hours approved records (Req 88)
router.get('/my-approved', controller.getMyApprovedRecords);

// Req 97: Advising student views combined payment and deferred-charge history
router.get('/my-history', requireRole('student'), controller.getStudentPaymentHistory);

// Financial records management (Coordinator & Administrator) (Reqs 98, 99, 100, 127)
router.get(
  '/export',
  requireRole('coordinator', 'administrator'),
  validate(exportFinancialRecordsQuerySchema, 'query'),
  controller.exportFinancialRecords
);

router.get(
  '/',
  requireRole('coordinator', 'administrator'),
  validate(listFinancialRecordsQuerySchema, 'query'),
  controller.listFinancialRecords
);

// Extra-hours / financial record details:
// - Req 101: Coordinator & Administrator can view any record
// - Req 88: Advising Student can view their own approved extra-hours request details
router.get(
  '/:id',
  validate(recordIdParamSchema, 'params'),
  controller.getFinancialRecordDetails
);

// Req 90: Advising student chooses settlement option (pay_now or next_installment)
router.post(
  '/:id/settlement-choice',
  requireRole('student'),
  validate(recordIdParamSchema, 'params'),
  validate(chooseSettlementOptionSchema, 'body'),
  controller.chooseSettlementOption
);

export default router;
