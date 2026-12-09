// Routes: normal students' whole-schedule swap requests (reqs 35-39), mounted at /api/swap-requests
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  submitSwapRequest, listMySwapRequests, withdrawSwapRequest, listOpenSwapRequests, completeSwapRequest,
  listSwapPaths, completeDoubleSwap,
} from './swaps.controller.js';
import { createSwapRequestSchema, swapIdParamSchema, completeSwapSchema, doubleSwapSchema } from './swaps.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

// Req 35 (Normal Student)
router.post('/', student, validate(createSwapRequestSchema), submitSwapRequest);

// Req 38 (Normal Student): no body or params, so nothing to validate
router.get('/me', student, listMySwapRequests);

// Req 36 (Normal Student): other students' open requests I can complete; no body or params
router.get('/open', student, listOpenSwapRequests);

// Req 37 (Normal Student): complete another student's open request; optional { confirm }
router.post('/:id/complete', student, validate(swapIdParamSchema, 'params'), validate(completeSwapSchema), completeSwapRequest);

// Double swap (Normal Student): every direct and two-step path to another group; no body or params
router.get('/paths', student, listSwapPaths);

// Double swap (Normal Student): take a two-step path { firstRequestId, secondRequestId, confirm? }
router.post('/double', student, validate(doubleSwapSchema), completeDoubleSwap);

// Req 39 (Normal Student): no body, only the :id is validated
router.patch('/:id/withdraw', student, validate(swapIdParamSchema, 'params'), withdrawSwapRequest);

export default router;
