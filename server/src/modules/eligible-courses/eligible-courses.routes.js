// Routes: the courses an advising student is eligible to take in a term (req 70),
// mounted at /api/eligible-courses
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { getEligibleCourses } from './eligible-courses.controller.js';
import { studentIdParamsSchema, eligibleCoursesQuerySchema } from './eligible-courses.validation.js';
// Req 75
import { getCourseSlots } from './eligible-courses.controller.js';
import { courseSlotsQuerySchema } from './eligible-courses.validation.js';
// Req 76
import { assignCourseSlots } from './eligible-courses.controller.js';
import { assignSlotsSchema } from './eligible-courses.validation.js';
// Req 77
import { changeCourseSlots } from './eligible-courses.controller.js';
import { changeSlotsSchema } from './eligible-courses.validation.js';
// Req 78
import { removeCourseSlots } from './eligible-courses.controller.js';
import { removeSlotsSchema } from './eligible-courses.validation.js';
// Req 79
import { getScheduleValidation } from './eligible-courses.controller.js';

const router = Router();

// Req 75 (Advisor / Coordinator): a chosen course's lecture, tutorial and lab slots with remaining
// capacity. Above '/:studentId' only for readability: the paths can't match each other.
router.get(
  '/:studentId/slots',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(courseSlotsQuerySchema, 'query'),
  getCourseSlots
);

// Req 79 (Advisor / Coordinator): every validation issue in the student's schedule for the term
// (read-only, no body)
router.get(
  '/:studentId/validation',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(eligibleCoursesQuerySchema, 'query'),
  getScheduleValidation
);

// Req 70 (Advisor / Coordinator): the student's own Advisor (checked in the service) or any Coordinator
router.get(
  '/:studentId',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(eligibleCoursesQuerySchema, 'query'),
  getEligibleCourses
);

// Req 76 (Advisor / Coordinator): assign a course's lecture, tutorial and lab slots to the student's
// draft; no overlaps, seats taken atomically
router.post(
  '/:studentId/assignments',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(assignSlotsSchema),
  assignCourseSlots
);

// Req 77 (Advisor / Coordinator): change a student's assigned slots of a course (same course, any type);
// no overlaps, seats moved atomically
router.patch(
  '/:studentId/assignments',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(changeSlotsSchema),
  changeCourseSlots
);

// Req 78 (Advisor / Coordinator): remove a student's assigned slots of a course (or the whole course);
// rows removed and seats given back atomically. POST because the request has a body.
router.post(
  '/:studentId/assignments/remove',
  auth,
  requireRole('advisor', 'coordinator'),
  validate(studentIdParamsSchema, 'params'),
  validate(removeSlotsSchema),
  removeCourseSlots
);

export default router;
