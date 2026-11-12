// Routes: advising students' slot-change requests (reqs 40-42), mounted at /api/slot-change-requests
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { requestSlotChange } from './slot-changes.controller.js';
import { createSlotChangeSchema } from './slot-changes.validation.js';
// Req 43
import { listSlotChangeRequests } from './slot-changes.controller.js';
import { listSlotChangesQuerySchema } from './slot-changes.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

// Req 40 (Advising Student)
router.post('/', student, validate(createSlotChangeSchema), requestSlotChange);

// Req 43 (Advisor / Coordinator): an Advisor sees their assigned students' requests, a Coordinator all
router.get('/', auth, requireRole('advisor', 'coordinator'), validate(listSlotChangesQuerySchema, 'query'), listSlotChangeRequests);

export default router;
