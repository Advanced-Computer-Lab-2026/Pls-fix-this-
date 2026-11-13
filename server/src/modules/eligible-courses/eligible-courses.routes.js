// Routes: the courses an advising student is eligible to take in a term (req 70),
// mounted at /api/eligible-courses
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { getEligibleCourses } from './eligible-courses.controller.js';
import { studentIdParamsSchema, eligibleCoursesQuerySchema } from './eligible-courses.validation.js';

const router = Router();

// Req 70 (Advisor / Coordinator): the student's own Advisor (checked in the service) or any Coordinator
router.get(
  '/:studentId',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(eligibleCoursesQuerySchema, 'query'),
  getEligibleCourses
);

export default router;
