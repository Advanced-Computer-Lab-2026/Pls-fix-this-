// Routes: advising students' draft schedules (Advisor / Coordinator)
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import { openDraftSchedule, addCourse } from './advisingSchedules.controller.js';
import { studentIdParamSchema, openDraftScheduleSchema, addCourseSchema } from './advisingSchedules.validation.js';

const router = Router();

// auth is attached per route, not with router.use(auth): this router is mounted without a
// prefix, so router.use(auth) would also block other modules' public routes such as login
const advisingStaff = [auth, requireRole('advisor', 'coordinator')];

// Req 62 (Advisor / Coordinator)
router.post('/students/:studentId/draft-schedule', advisingStaff, validate(studentIdParamSchema, 'params'), validate(openDraftScheduleSchema), openDraftSchedule);

// Req 71 (Advisor / Coordinator): add an eligible, non-mandatory course to the draft
router.post('/students/:studentId/draft-schedule/courses', advisingStaff, validate(studentIdParamSchema, 'params'), validate(addCourseSchema), addCourse);

export default router;
