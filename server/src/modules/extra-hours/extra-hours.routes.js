// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './extra-hours.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema, idParamsSchema, createSchema, decisionSchema, mandatoryCoursesQuerySchema } from './extra-hours.validation.js';

const router = Router();

// Req 83: an Advisor requests extra hours for one of their advising students
router.post('/', auth, requireRole('advisor'), validate(createSchema), controller.createRequest);

// Req 84 (list) + req 85 (search by ?studentId=) + req 86 (?advisor=&decision=&settlementOption=&settlementStatus=)
router.get('/', auth, requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.listRequests);
// Req 86: values for the filter dropdowns. Must stay above '/:id', or "filter-options" would be read as an id.
router.get('/filter-options', auth, requireRole('coordinator'), controller.getFilterOptions);
// Req 83: the student's mandatory courses (failed, absent, never taken) an Advisor can ask for with
// extra hours in a term. Above '/:id'.
router.get('/mandatory-courses', auth, requireRole('advisor'), validate(mandatoryCoursesQuerySchema, 'query'), controller.listMandatoryCourses);
// Req 83: whether extra hours can be requested for the student in a term, how many, and why not. Above '/:id'.
router.get('/eligibility', auth, requireRole('advisor'), validate(mandatoryCoursesQuerySchema, 'query'), controller.getRequestEligibility);
// Req 95: a student's or an Advisor's own requests (to open their history). Also above '/:id'.
router.get('/mine', auth, requireRole('student', 'advisor'), controller.listMyRequests);
// Req 84: one request's details
router.get('/:id', auth, requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.getRequest);

// Req 87: the Coordinator approves or rejects a pending request with a response note
router.patch(
  '/:id/decision',
  auth,
  requireRole('coordinator'),
  validate(idParamsSchema, 'params'),
  validate(decisionSchema),
  controller.decideRequest
);

// Req 95: status and decision history (the student, their Advisor, or a Coordinator)
router.get(
  '/:id/history',
  auth,
  requireRole('student', 'advisor', 'coordinator'),
  validate(idParamsSchema, 'params'),
  controller.getHistory
);

// Req 96: the Advisor withdraws a request before the Coordinator decides (no body)
router.patch('/:id/withdraw', auth, requireRole('advisor'), validate(idParamsSchema, 'params'), controller.withdrawRequest);

export default router;
