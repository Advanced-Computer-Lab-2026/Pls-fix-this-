// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import * as controller from './schedule-preferences.controller.js';
import { validateTermId, validatePreferencesBody } from './schedule-preferences.validation.js';

const router = Router();

// Students only; the service also checks the student is an advising student
router.use(auth, requireRole('student'));
router.use('/:termId', validateTermId);

// Req 57: view, then submit or update, my preferences for a term (before its advising deadline)
router.get('/:termId', controller.getMyPreferences);
router.put('/:termId', validatePreferencesBody, controller.submitMyPreferences);

export default router;
