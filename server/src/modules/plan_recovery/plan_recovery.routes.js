// Routes: the Living plan (plan recovery) of an accepted graduation plan
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import * as planRecoveryController from './plan_recovery.controller.js';
import { choicesSchema, studentIdParamsSchema } from './plan_recovery.validation.js';

const router = Router();

router.use(auth);

// The student's accepted plan compared with what happened, the options for every affected course
// and the projected path (with their saved choices, or the recommended ones)
router.get('/mine', requireRole('student'), planRecoveryController.getMine);
// The projected path for these picks, without saving them
router.post('/mine/preview', requireRole('student'), validate(choicesSchema), planRecoveryController.previewMine);
// The student continues with this path (the accepted plan itself is never changed)
router.put('/mine', requireRole('student'), validate(choicesSchema), planRecoveryController.saveMine);
// Read-only, for the student's Advisor and Coordinators (the same people who can see the plan)
router.get(
  '/students/:studentId',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  planRecoveryController.getForStudent
);

export default router;
