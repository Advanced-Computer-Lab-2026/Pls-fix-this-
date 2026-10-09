// Routes: URL + middleware chain, calls the controller
// No logic here, only which checks run before which controller.
import { Router } from 'express';
import { validate } from '../../core/middleware/validate.js';
// auth: must be logged in (sets req.user); requireRole: req.user.role must match
import { auth, requireRole } from '../../core/middleware/auth.js';
import {
  createCourseSchema,
  updateCourseSchema,
  listCoursesQuerySchema,
  idParamSchema,
  importCoursesSchema,
  importQuerySchema,
  proposedHoursQuerySchema,
} from './courses.validation.js';
import * as controller from './courses.controller.js';

const router = Router();

// Administrator creates a course in the catalogue
// Order matters: logged in (401) -> administrator (403) -> valid body (400) -> controller
router.post('/', auth, requireRole('administrator'), validate(createCourseSchema), controller.createCourse);

// Administrator imports several courses from a CSV file's text (req 128); ?dryRun=true only checks it
router.post(
  '/import',
  auth,
  requireRole('administrator'),
  validate(importQuerySchema, 'query'),
  validate(importCoursesSchema),
  controller.importCourses
);

// Any logged-in user can view the catalogue and a course's details
router.get('/', auth, validate(listCoursesQuerySchema, 'query'), controller.listCourses);
router.get('/:id', auth, validate(idParamSchema, 'params'), controller.getCourse);

// Before changing a course's hours: which of its offerings would not match them (Administrator)
router.get(
  '/:id/offerings-to-adjust',
  auth,
  requireRole('administrator'),
  validate(idParamSchema, 'params'),
  validate(proposedHoursQuerySchema, 'query'),
  controller.getOfferingsToAdjust
);

// Administrator updates a course; send only the fields to change.
// New hours are refused (409) until the course's offerings match them
router.patch(
  '/:id',
  auth,
  requireRole('administrator'),
  validate(idParamSchema, 'params'),
  validate(updateCourseSchema),
  controller.updateCourse
);

// Administrator deletes a course (no body). Past offerings are kept as history
router.delete('/:id', auth, requireRole('administrator'), validate(idParamSchema, 'params'), controller.deleteCourse);

export default router;
