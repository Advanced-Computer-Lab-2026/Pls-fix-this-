// Routes: the Living plan (plan recovery) of an accepted graduation plan
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import * as planRecoveryController from './plan_recovery.controller.js';
import { choicesSchema, studentIdParamsSchema, whatIfSchema } from './plan_recovery.validation.js';

const router = Router();

router.use(auth);

// The student's accepted plan compared with what happened, the options for every affected course
// and the projected path (with their saved choices, or the recommended ones)
router.get('/mine', requireRole('student'), planRecoveryController.getMine);
// The projected path for these picks, without saving them
router.post('/mine/preview', requireRole('student'), validate(choicesSchema), planRecoveryController.previewMine);
// The student continues with this path (the accepted plan itself is never changed)
router.put('/mine', requireRole('student'), validate(choicesSchema), planRecoveryController.saveMine);
// Undo: the student goes back to the recommended options (no saved path)
router.delete('/mine', requireRole('student'), planRecoveryController.withdrawMine);
// "What if I fail this?": the path if these running-term courses were failed (nothing is saved)
router.post('/mine/what-if', requireRole('student'), validate(whatIfSchema), planRecoveryController.whatIfMine);
// The Advisor's (or a Coordinator's) students with an accepted plan: who is off track, and who chose a path
router.get('/students', requireRole('advisor', 'coordinator'), planRecoveryController.listStudents);
// Read-only, for the student's Advisor and Coordinators (the same people who can see the plan)
router.get(
  '/students/:studentId',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  planRecoveryController.getForStudent
);
// The Advisor saw the student's saved path (the student is told)
router.post(
  '/students/:studentId/acknowledge',
  requireRole('advisor'),
  validate(studentIdParamsSchema, 'params'),
  planRecoveryController.acknowledge
);

export default router;
