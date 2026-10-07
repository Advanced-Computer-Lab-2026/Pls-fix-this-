// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import * as controller from './schedule-preferences.controller.js';
import {
  validateStudentId,
  validateTermId,
  validatePreferencesBody,
} from './schedule-preferences.validation.js';
import { ROLES } from './schedule-preferences.rules.js';

const router = Router();

router.use(auth);

// Req 58: an Advisor (assigned students only) or Coordinator views a student's preferences.
// Declared before '/:termId' so 'students' is never read as a term id.
router.get(
  '/students/:studentId/terms/:termId',
  requireRole(ROLES.ADVISOR, ROLES.COORDINATOR),
  validateStudentId,
  validateTermId,
  controller.getStudentPreferences
);

// Req 57: an advising student views, then submits or updates, their own preferences
// for a term (before its advising deadline); the service checks the student type
const student = [requireRole(ROLES.STUDENT), validateTermId];
router.get('/:termId', ...student, controller.getMyPreferences);
router.put('/:termId', ...student, validatePreferencesBody, controller.submitMyPreferences);

export default router;
