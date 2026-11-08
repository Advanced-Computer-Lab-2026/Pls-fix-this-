// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './extra-hours.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema, idParamsSchema } from './extra-hours.validation.js';

const router = Router();

// Req 84 (list) + req 85 (search by ?studentId=)
router.get('/', auth, requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.listRequests);
// Req 84: one request's details
router.get('/:id', auth, requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.getRequest);

export default router;
