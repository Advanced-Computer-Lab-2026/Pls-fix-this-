import { Router } from 'express';
import * as controller from './users.controller.js';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import { updateStatusSchema, listUsersQuerySchema } from './users.validation.js';

const router = Router();

// GET /api/users/me/profile
// Any logged-in user. There is no id in the URL: the profile is always the caller's own
router.get('/me/profile', auth, controller.getMyProfile);

// GET /api/users?search=&role=&accountStatus=&page=&limit=
// Req 10: an administrator finds any account (staff or student) to activate or deactivate it
router.get(
  '/',
  auth,
  requireRole('administrator'),
  validate(listUsersQuerySchema, 'query'),
  controller.listAccounts
);

// PATCH /api/users/:id/status
// Only an administrator can access this route
router.patch(
  '/:id/status', 
  auth, 
  requireRole('administrator'), 
  validate(updateStatusSchema), 
  controller.updateAccountStatus
);

export default router;