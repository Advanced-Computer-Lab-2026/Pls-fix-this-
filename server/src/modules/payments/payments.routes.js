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
} from './payments.validation.js';

const router = Router();

// Financial records management (Coordinator & Administrator)
// Reqs 98, 99, 100, 101, 127
router.use(auth);
router.use(requireRole('coordinator', 'administrator'));

router.get('/export', validate(exportFinancialRecordsQuerySchema, 'query'), controller.exportFinancialRecords);
router.get('/', validate(listFinancialRecordsQuerySchema, 'query'), controller.listFinancialRecords);
router.get('/:id', validate(recordIdParamSchema, 'params'), controller.getFinancialRecordDetails);

export default router;
