// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './extra-hours.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema, idParamsSchema, createSchema, decisionSchema } from './extra-hours.validation.js';

const router = Router();

// Req 83: an Advisor requests extra hours for one of their advising students
router.post('/', auth, requireRole('advisor'), validate(createSchema), controller.createRequest);

// Req 84 (list) + req 85 (search by ?studentId=)
router.get('/', auth, requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.listRequests);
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

export default router;
