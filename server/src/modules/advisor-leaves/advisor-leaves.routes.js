// Routes: URL + middleware chain, calls the controller (Sprint 3: sick leave and temporary cover)
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as controller from './advisor-leaves.controller.js';
import {
  fileSchema, listQuerySchema, idParamsSchema, groupParamsSchema, groupsSchema, extendSchema,
} from './advisor-leaves.validation.js';

const router = Router();

router.use(auth);

// An advisor files their own sick leave; the Coordinator files one for an advisor (no approval step)
router.post('/', requireRole('advisor', 'coordinator'), validate(fileSchema), controller.file);
// The Coordinator's list (?status=awaiting_cover|covered|ended|open)
router.get('/', requireRole('coordinator'), validate(listQuerySchema, 'query'), controller.list);
// The advisor's own current leave, read-only, with their students' status report
router.get('/mine', requireRole('advisor'), controller.mine);
// The cover offers made to the advisor
router.get('/offers', requireRole('advisor'), controller.offers);
// One leave, and the advisors who may cover it
router.get('/:id', requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.getOne);
router.get('/:id/available-advisors', requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.availableAdvisors);
// A fair split of the students to start from (nothing is saved)
router.get('/:id/suggested-groups', requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.suggestedGroups);
// The status report of the leave's students (the service checks who may see which students)
router.get('/:id/report', requireRole('advisor', 'coordinator'), validate(idParamsSchema, 'params'), controller.report);
// The Coordinator splits the students into groups and offers each to one or more advisors
router.put('/:id/groups', requireRole('coordinator'), validate(idParamsSchema, 'params'), validate(groupsSchema), controller.setGroups);
// An advisor offered a group accepts it (the first to accept covers it) or declines it; no body
router.post('/:id/groups/:groupId/accept', requireRole('advisor'), validate(groupParamsSchema, 'params'), controller.accept);
router.post('/:id/groups/:groupId/decline', requireRole('advisor'), validate(groupParamsSchema, 'params'), controller.decline);
// The Coordinator ends the leave early (no body) or moves its return date
router.patch('/:id/end', requireRole('coordinator'), validate(idParamsSchema, 'params'), controller.end);
router.patch('/:id/extend', requireRole('coordinator'), validate(idParamsSchema, 'params'), validate(extendSchema), controller.extend);
// The advisor who is back closes the summary of their return; no body (the service checks it is their leave)
router.patch('/:id/return-seen', requireRole('advisor'), validate(idParamsSchema, 'params'), controller.returnSeen);

export default router;
