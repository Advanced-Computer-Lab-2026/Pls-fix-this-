// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './academicTerms.controller.js';
import { createTermSchema } from './academicTerms.validation.js';
import { validate } from '../../core/middleware/validate.js';
import { auth, requireRole } from '../../core/middleware/auth.js';

const router = Router();

router.post('/', auth, requireRole('Admin'), validate(createTermSchema), controller.createTerm);

export default router;
