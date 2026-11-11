// Routes: normal students' whole-schedule swap requests (reqs 35-39), mounted at /api/swap-requests
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { submitSwapRequest } from './swaps.controller.js';
import { createSwapRequestSchema } from './swaps.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

// Req 35 (Normal Student)
router.post('/', student, validate(createSwapRequestSchema), submitSwapRequest);

export default router;
