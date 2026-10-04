// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import * as advisingController from './advising.controller.js';
import { listStudentsQuery, studentIdParam } from './advising.validation.js';

const router = Router();

router.use(auth);

router.get(
  '/students',
  requireRole('advisor'),
  validate(listStudentsQuery),
  advisingController.listStudents
);
router.get(
  '/students/:id',
  requireRole('advisor'),
  validate(studentIdParam),
  advisingController.getStudent
);

export default router;
