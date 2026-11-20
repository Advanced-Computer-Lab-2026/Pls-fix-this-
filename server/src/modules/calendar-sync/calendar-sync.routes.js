// Third-party calendar sync (students): connect Google Calendar with OAuth and copy the processed
// schedule into it as weekly recurring events. Mounted at /api/calendar.
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import * as controller from './calendar-sync.controller.js';
import { termBodySchema, statusQuerySchema, callbackQuerySchema } from './calendar-sync.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

router.get('/google/status', student, validate(statusQuerySchema, 'query'), controller.getStatus);
router.post('/google/connect', student, validate(termBodySchema), controller.connect);
router.post('/google/sync', student, validate(termBodySchema), controller.sync);
router.delete('/google', student, controller.disconnect); // no body -> no validate

// Public on purpose: Google redirects the browser here, without our access token. The one-time,
// expiring state (created by /google/connect for a logged-in student) identifies who it is for.
router.get('/google/callback', validate(callbackQuerySchema, 'query'), controller.callback);

export default router;
