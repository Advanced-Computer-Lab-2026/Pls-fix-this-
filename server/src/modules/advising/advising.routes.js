// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as advisingController from './advising.controller.js';
import {
  listStudentsQuerySchema,
  studentIdParamsSchema,
  termQuerySchema,
  mandatorySelectionSchema,
  bachelorProjectSchema,
} from './advising.validation.js';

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

// Req 63: the mandatory courses that can go into the term's draft, and adding the selected ones.
// The student's own Advisor or any Coordinator (Team 4's draft rule, checked in the service).
router.get(
  '/students/:studentId/mandatory-selection',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(termQuerySchema, 'query'),
  advisingController.getMandatorySelection
);
router.post(
  '/students/:studentId/mandatory-selection',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(mandatorySelectionSchema),
  advisingController.selectMandatoryCourses
);

// Req 60: whether the student can take the bachelor project and in which Winter or Spring term, and
// adding it to that term's draft. The student's own Advisor or any Coordinator (Team 4's draft rule).
router.get(
  '/students/:studentId/bachelor-project',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  advisingController.getBachelorProject
);
router.post(
  '/students/:studentId/bachelor-project',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(bachelorProjectSchema),
  advisingController.addBachelorProject
);

export default router;
