// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './activity-history.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema, studentIdParamsSchema } from './activity-history.validation.js';

const router = Router();

router.use(auth, requireRole('coordinator', 'administrator'));

// Req 123 global history page, filtered by req 124 (?action=, ?from=, ?to=)
router.get('/', validate(listQuerySchema, 'query'), controller.listActivity);
// Req 123 from a student's advising details (same filters)
router.get(
  '/students/:studentId',
  validate(studentIdParamsSchema, 'params'),
  validate(listQuerySchema, 'query'),
  controller.listStudentActivity
);

export default router;
