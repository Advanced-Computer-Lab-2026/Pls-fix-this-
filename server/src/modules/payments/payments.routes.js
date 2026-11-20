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
  reversalSchema,
} from './payments.validation.js';

const router = Router();

router.use(auth);

// Student extra-hours approved records (Req 88)
router.get('/my-approved', requireRole('student'), controller.getMyApprovedRecords);

// Req 88: the Payment requests page (bills still to settle, rejected requests, wallet balance)
router.get('/my-requests', requireRole('student'), controller.getMyPaymentRequests);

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

// Req 94: a settled bill's payment receipt or deferred-payment confirmation as a PDF (its student, or staff)
router.get(
  '/:id/receipt',
  requireRole('student', 'coordinator', 'administrator'),
  validate(recordIdParamSchema, 'params'),
  controller.downloadReceipt
);

// Req 102: Coordinator / Administrator refund a paid bill, or cancel an unpaid deferred charge, with a reason
router.post(
  '/:id/refund',
  requireRole('coordinator', 'administrator'),
  validate(recordIdParamSchema, 'params'),
  validate(reversalSchema),
  controller.refundPayment
);
router.post(
  '/:id/cancel-deferral',
  requireRole('coordinator', 'administrator'),
  validate(recordIdParamSchema, 'params'),
  validate(reversalSchema),
  controller.cancelDeferredCharge
);

// Req 91: Advising student pays a bill from their wallet (no body; the amount is the bill's total)
router.post('/:id/pay-with-wallet', requireRole('student'), validate(recordIdParamSchema, 'params'), controller.payWithWallet);

// Reqs 90, 92: Advising student chooses settlement option (pay_now or next_installment).
// next_installment adds the amount to the next installment (a deferred charge) straight away.
router.post(
  '/:id/settlement-choice',
  requireRole('student'),
  validate(recordIdParamSchema, 'params'),
  validate(chooseSettlementOptionSchema, 'body'),
  controller.chooseSettlementOption
);

export default router;
