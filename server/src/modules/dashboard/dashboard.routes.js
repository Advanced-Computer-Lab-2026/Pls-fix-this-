// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './dashboard.controller.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { dashboardQuerySchema } from './dashboard.validation.js';

const router = Router();

// Req 122: the Coordinator's pending-work dashboard (read-only: statuses are derived, never edited)
router.get('/', auth, requireRole('coordinator'), validate(dashboardQuerySchema, 'query'), controller.getDashboard);

export default router;
