import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  listAvailableSlots,
  listTemplates,
  listGroupFreePeriods,
  getSlotMoveOptions,
  createLectureGroup,
  updateLectureGroup,
  createTutorialGroup,
  updateTutorialGroup,
  deleteLectureGroup,
  deleteTutorialGroup,
  assignStudents,
  getMySchedule,
  getStudentSchedule,
  getMyCourses,
  getMyCourseDetails,
  getMySwapGroups,
  downloadMySchedulePdf,
  openDraftSchedule,
  processSchedule,
  reopenSchedule,
} from './schedules.controller.js';
import {
  studentIdParamSchema,
  idParamSchema,
  courseCodeParamSchema,
  termQuerySchema,
  availableSlotsQuerySchema,
  freePeriodsQuerySchema,
  slotMoveQuerySchema,
  createLectureGroupSchema,
  updateLectureGroupSchema,
  createTutorialGroupSchema,
  updateTutorialGroupSchema,
  assignStudentsSchema,
  openDraftScheduleSchema,
  reopenScheduleSchema
} from './schedules.validation.js';

const router = Router();

// auth is attached per route, not with router.use(auth): this router is mounted without a
// prefix, so router.use(auth) would also block other modules' public routes such as login
const student = [auth, requireRole('student')];
const coordinator = [auth, requireRole('coordinator')];
const staff = [auth, requireRole('advisor', 'coordinator', 'administrator')];
const planner = [auth, requireRole('coordinator', 'administrator')];
const advisingStaff = [auth, requireRole('advisor', 'coordinator')];
const advisorOrCoordinator = [auth, requireRole('advisor', 'coordinator')];

// Reqs 28, 29 (Coordinator)
router.get('/slots/available', coordinator, validate(availableSlotsQuerySchema, 'query'), listAvailableSlots);
router.get('/lecture-groups', planner, validate(freePeriodsQuerySchema, 'query'), listTemplates);
router.post('/lecture-groups', coordinator, validate(createLectureGroupSchema), createLectureGroup);
router.patch('/lecture-groups/:id', coordinator, validate(idParamSchema, 'params'), validate(updateLectureGroupSchema), updateLectureGroup);
router.post('/tutorial-groups', coordinator, validate(createTutorialGroupSchema), createTutorialGroup);
router.patch('/tutorial-groups/:id', coordinator, validate(idParamSchema, 'params'), validate(updateTutorialGroupSchema), updateTutorialGroup);
// Removing a group: only while no student is assigned to it (no body -> no validate)
router.delete('/lecture-groups/:id', coordinator, validate(idParamSchema, 'params'), deleteLectureGroup);
router.delete('/tutorial-groups/:id', coordinator, validate(idParamSchema, 'params'), deleteTutorialGroup);

// Free time of every template, and where a slot could move without clashing in the templates
// that use it (helps reqs 25 and 29)
router.get('/template-groups/free-periods', planner, validate(freePeriodsQuerySchema, 'query'), listGroupFreePeriods);
router.get('/slots/:id/move-options', planner, validate(idParamSchema, 'params'), validate(slotMoveQuerySchema, 'query'), getSlotMoveOptions);

// Req 30 (Coordinator)
router.post('/schedules/assign', coordinator, validate(assignStudentsSchema), assignStudents);

// Reqs 31–34, 49 (students)
router.get('/schedules/me', student, validate(termQuerySchema, 'query'), getMySchedule);
router.get('/schedules/me/courses', student, validate(termQuerySchema, 'query'), getMyCourses);
router.get('/schedules/me/courses/:courseCode', student, validate(courseCodeParamSchema, 'params'), validate(termQuerySchema, 'query'), getMyCourseDetails);
router.get('/schedules/me/swap-groups', student, getMySwapGroups);
router.get('/schedules/me/pdf', student, validate(termQuerySchema, 'query'), downloadMySchedulePdf);

// Req 81 (Advisor / Coordinator): process an advising schedule (no body -> only the :id is validated)
router.patch('/schedules/:id/process', advisorOrCoordinator, validate(idParamSchema, 'params'), processSchedule);

// Req 82 (Advisor / Coordinator): reopen a processed advising schedule, with a reason
router.patch('/schedules/:id/reopen', advisorOrCoordinator, validate(idParamSchema, 'params'), validate(reopenScheduleSchema), reopenSchedule);

// Req 31 (Advisor / Coordinator / Administrator)
router.get('/students/:studentId/schedule', staff, validate(studentIdParamSchema, 'params'), validate(termQuerySchema, 'query'), getStudentSchedule);

// Req 62 (Advisor / Coordinator)
router.post('/students/:studentId/draft-schedule',advisingStaff,validate(studentIdParamSchema, 'params'),validate(openDraftScheduleSchema),openDraftSchedule);

export default router;
