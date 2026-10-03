// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import * as advisingController from './advising.controller.js';

const router = Router();

router.use(auth);

router.get('/students', requireRole('advisor'), advisingController.listStudents);

export default router;
