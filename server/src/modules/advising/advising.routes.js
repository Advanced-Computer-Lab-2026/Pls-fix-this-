// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as advisingController from './advising.controller.js';
import { listStudentsQuerySchema, studentIdParamsSchema } from './advising.validation.js';

const router = Router();

router.use(auth);

router.get(
  '/students',
  requireRole('advisor'),
  validate(listStudentsQuerySchema, 'query'),
  advisingController.listStudents
);
// Reqs 52 and 67: the choices of the Advisor filter (their ids go in ?advisor=)
router.get('/advisors', requireRole('advisor', 'coordinator'), advisingController.listAdvisors);
router.get(
  '/students/:studentId',
  requireRole('advisor'),
  validate(studentIdParamsSchema, 'params'),
  advisingController.getStudent
);
// Req 59: advising reason, allowance, schedule status and bachelor eligibility
router.get(
  '/students/:studentId/summary',
  requireRole('advisor', 'coordinator', 'administrator'),
  validate(studentIdParamsSchema, 'params'),
  advisingController.getSummary
);
router.get(
  '/students/:studentId/mandatory-candidates',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  advisingController.getMandatoryCandidates
);

export default router;
