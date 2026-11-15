// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './probation-warnings.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema } from './probation-warnings.validation.js';

const router = Router();
const staff = [auth, requireRole('coordinator', 'administrator')];

// The probation warnings sent so far
router.get('/', ...staff, validate(listQuerySchema, 'query'), controller.listWarnings);

// Req 118: the check normally runs every day; this runs it now (no body)
router.post('/run', ...staff, controller.runNow);

export default router;
