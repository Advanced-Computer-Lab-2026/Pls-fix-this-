// Routes: advising students' slot-change requests (reqs 40-42), mounted at /api/slot-change-requests
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  requestSlotChange, listSlotChangeRequests, listMySlotChangeRequests, withdrawSlotChange, getSlotChangeRequest,
  getSlotChangeAlternatives, decideSlotChange,
} from './slot-changes.controller.js';
import {
  createSlotChangeSchema, listSlotChangesQuerySchema, slotChangeIdParamSchema, decisionSchema,
} from './slot-changes.validation.js';

const router = Router();
const student = [auth, requireRole('student')];

// Req 40 (Advising Student)
router.post('/', student, validate(createSlotChangeSchema), requestSlotChange);

// Reqs 43-45 (Advisor / Coordinator): an Advisor sees their assigned students' requests, a Coordinator all;
// ?search= (student ID, name or course code) and ?status=&termId=&advisorId=&courseCode=&from=&to=
router.get('/', auth, requireRole('advisor', 'coordinator'), validate(listSlotChangesQuerySchema, 'query'), listSlotChangeRequests);
// Req 41 (Advising Student): no body or params, so nothing to validate
router.get('/me', student, listMySlotChangeRequests);

// Req 46 (Advisor / Coordinator): one request's details, opened from the list (only the :id is
// validated). After '/me', so "me" is never read as an id.
router.get('/:id', auth, requireRole('advisor', 'coordinator'), validate(slotChangeIdParamSchema, 'params'), getSlotChangeRequest);

// Req 47 (Advisor / Coordinator): the current slot next to its alternatives, with remaining seats and
// timetable clashes (read-only, no body)
router.get('/:id/alternatives', auth, requireRole('advisor', 'coordinator'), validate(slotChangeIdParamSchema, 'params'), getSlotChangeAlternatives);

// Req 48 (Advisor / Coordinator): approve (with the replacement slot) or reject, with an optional note
router.patch(
  '/:id/decision',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(slotChangeIdParamSchema, 'params'),
  validate(decisionSchema),
  decideSlotChange
);

// Req 42 (Advising Student): no body, only the :id is validated
router.patch('/:id/withdraw', student, validate(slotChangeIdParamSchema, 'params'), withdrawSlotChange);

export default router;
