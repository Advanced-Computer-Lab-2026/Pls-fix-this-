// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as controller from './mandatory-removals.controller.js';
import {
  createSchema,
  decisionSchema,
  listQuerySchema,
  idParamsSchema,
  studentIdParamsSchema,
  reasonsQuerySchema,
} from './mandatory-removals.validation.js';

const router = Router();

router.use(auth);

// Req 64: the student's assigned Advisor requests a removal (the service checks the assignment)
router.post('/', requireRole('advisor'), validate(createSchema), controller.create);
// Req 64: one student's requests, for the Mandatory candidates tab
router.get(
  '/students/:studentId',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  controller.listForStudent
);
// Req 64: which removal reasons apply to one of the student's mandatory courses (?courseCode=)
router.get(
  '/students/:studentId/reasons',
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(reasonsQuerySchema, 'query'),
  controller.reasons
);
// Reqs 65-67: list, search (?search=) and filters (?advisor=&status=&from=&to=)
router.get('/', requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.list);
// Req 68: one request's details
router.get('/:id', requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.getOne);
// Req 69: approve or reject with a response note
router.patch(
  '/:id/decision',
  requireRole('coordinator'),
  validate(idParamsSchema, 'params'),
  validate(decisionSchema),
  controller.decide
);

export default router;
