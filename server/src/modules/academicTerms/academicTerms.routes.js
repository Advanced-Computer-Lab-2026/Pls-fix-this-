// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './academicTerms.controller.js';
import { createTermSchema, updateTermSchema, idParamSchema } from './academicTerms.validation.js';
import { validate } from '../../core/middleware/validate.js';
import { auth, requireRole } from '../../core/middleware/auth.js';

const router = Router();

// Reads are open to every logged-in role: advisors, students and other modules' screens need term info
router.get('/', auth, controller.listTerms);
router.get('/:id', auth, validate(idParamSchema, 'params'), controller.getTerm);

router.post('/', auth, requireRole('administrator'), validate(createTermSchema), controller.createTerm);
router.patch(
  '/:id',
  auth,
  requireRole('administrator'),
  validate(idParamSchema, 'params'),
  validate(updateTermSchema),
  controller.updateTerm
);

export default router;
