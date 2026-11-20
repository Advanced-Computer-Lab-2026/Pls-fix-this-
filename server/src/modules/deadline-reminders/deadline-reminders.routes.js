// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './deadline-reminders.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { listQuerySchema } from './deadline-reminders.validation.js';

const router = Router();
const staff = [auth, requireRole('coordinator', 'administrator')];

// The advising-deadline reminders sent so far
router.get('/', ...staff, validate(listQuerySchema, 'query'), controller.listReminders);

// Req 121: the check normally runs every few hours; this runs it now (no body)
router.post('/run', ...staff, controller.runNow);

export default router;
