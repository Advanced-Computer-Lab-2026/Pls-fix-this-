import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  listAvailableSlots,
  createLectureGroup,
  updateLectureGroup,
  createTutorialGroup,
  updateTutorialGroup,
  assignStudents,
  getMySchedule,
  getStudentSchedule,
  getMyCourses,
  getMyCourseDetails,
  getMySwapGroups,
  downloadMySchedulePdf,
} from './schedules.controller.js';
import {
  studentIdParamSchema,
  idParamSchema,
  courseCodeParamSchema,
  termQuerySchema,
  createLectureGroupSchema,
  updateLectureGroupSchema,
  createTutorialGroupSchema,
  updateTutorialGroupSchema,
  assignStudentsSchema,
} from './schedules.validation.js';

const router = Router();

<<<<<<< HEAD
// auth is attached per route, not with router.use(auth): this router is mounted without a
// prefix, so router.use(auth) would also block other modules' public routes such as login
const student = [auth, requireRole('student')];
const coordinator = [auth, requireRole('coordinator')];
const staff = [auth, requireRole('advisor', 'coordinator', 'administrator')];
=======

>>>>>>> publishing

// Reqs 28, 29 (Coordinator)
router.get('/slots/available', coordinator, listAvailableSlots);
router.post('/lecture-groups', coordinator, validate(createLectureGroupSchema), createLectureGroup);
router.patch('/lecture-groups/:id', coordinator, validate(idParamSchema, 'params'), validate(updateLectureGroupSchema), updateLectureGroup);
router.post('/tutorial-groups', coordinator, validate(createTutorialGroupSchema), createTutorialGroup);
router.patch('/tutorial-groups/:id', coordinator, validate(idParamSchema, 'params'), validate(updateTutorialGroupSchema), updateTutorialGroup);

// Req 30 (Coordinator)
router.post('/schedules/assign', coordinator, validate(assignStudentsSchema), assignStudents);

// Reqs 31–34, 49 (students)
router.get('/schedules/me', student, validate(termQuerySchema, 'query'), getMySchedule);
router.get('/schedules/me/courses', student, validate(termQuerySchema, 'query'), getMyCourses);
router.get('/schedules/me/courses/:courseCode', student, validate(courseCodeParamSchema, 'params'), getMyCourseDetails);
router.get('/schedules/me/swap-groups', student, getMySwapGroups);
router.get('/schedules/me/pdf', student, downloadMySchedulePdf);

// Req 31 (Advisor / Coordinator / Administrator)
router.get('/students/:studentId/schedule', staff, validate(studentIdParamSchema, 'params'), validate(termQuerySchema, 'query'), getStudentSchedule);

export default router;
