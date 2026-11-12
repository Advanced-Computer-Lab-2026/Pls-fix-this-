// Routes: advising students' slot-change requests (reqs 40-42), mounted at /api/slot-change-requests
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { requestSlotChange } from './slot-changes.controller.js';
import { createSlotChangeSchema } from './slot-changes.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

// Req 40 (Advising Student)
router.post('/', student, validate(createSlotChangeSchema), requestSlotChange);

export default router;
