// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './exit-exams.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { createSchema, listQuerySchema, idParamsSchema, decisionSchema, eligibilityQuerySchema } from './exit-exams.validation.js';

const router = Router();

// Req 108: an Advisor requests an exit exam for one of their advising students
router.post('/', auth, requireRole('advisor'), validate(createSchema), controller.createRequest);

// The Coordinator's list and one request's details (to decide on them, req 109)
router.get('/', auth, requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.listRequests);
// Req 115: an advising student sees the requests submitted for them. Must stay above '/:id'.
// Advisors use it too, for their own advising students' requests.
router.get('/mine', auth, requireRole('student', 'advisor'), controller.listMyRequests);
// Req 108: whether an exit exam can be requested for the student, for which course, and why not. Above '/:id'.
router.get('/eligibility', auth, requireRole('advisor'), validate(eligibilityQuerySchema, 'query'), controller.getRequestEligibility);
router.get('/:id', auth, requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.getRequest);

// Req 109: the Coordinator approves or rejects a pending request with a response note
router.patch(
  '/:id/decision',
  auth,
  requireRole('coordinator'),
  validate(idParamsSchema, 'params'),
  validate(decisionSchema),
  controller.decideRequest
);

export default router;