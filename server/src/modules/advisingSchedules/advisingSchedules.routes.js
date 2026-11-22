// Routes: advising students' draft schedules (Advisor / Coordinator)
import { Router } from 'express';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';
import {
  openDraftSchedule, getDraft, saveDraft, markReady, getReadiness, getCreditHours, addCourse, removeCourse,
} from './advisingSchedules.controller.js';
import {
  studentIdParamSchema, openDraftScheduleSchema, saveDraftSchema, markReadySchema, addCourseSchema,
  draftCourseParamSchema, termQuerySchema,
} from './advisingSchedules.validation.js';

const router = Router();

// auth is attached per route, not with router.use(auth): this router is mounted without a
// prefix, so router.use(auth) would also block other modules' public routes such as login
const advisingStaff = [auth, requireRole('advisor', 'coordinator')];

// Req 62 (Advisor / Coordinator)
router.post('/students/:studentId/draft-schedule', advisingStaff, validate(studentIdParamSchema, 'params'), validate(openDraftScheduleSchema), openDraftSchedule);

// Req 74 (Advisor / Coordinator): Resume, the saved draft with its courses, slots, hours and the
// student's preferences (read-only, no body -> the term comes in the query)
router.get('/students/:studentId/draft-schedule', advisingStaff, validate(studentIdParamSchema, 'params'), validate(termQuerySchema, 'query'), getDraft);

// Req 74 (Advisor / Coordinator): Save, store the draft as it is (no validation) with a timestamp
router.post('/students/:studentId/draft-schedule/save', advisingStaff, validate(studentIdParamSchema, 'params'), validate(saveDraftSchema), saveDraft);

// Req 80 (Advisor / Coordinator): the issues Mark ready would find, as a list (read-only, no body)
router.get('/students/:studentId/draft-schedule/readiness', advisingStaff, validate(studentIdParamSchema, 'params'), validate(termQuerySchema, 'query'), getReadiness);

// Req 80 (Advisor / Coordinator): mark a complete, valid draft Ready for Student Review
router.post('/students/:studentId/draft-schedule/ready', advisingStaff, validate(studentIdParamSchema, 'params'), validate(markReadySchema), markReady);

// Req 73 (Advisor / Coordinator): the draft's selected, allowed, extra and remaining credit hours
// (read-only, no body -> the term comes in the query)
router.get('/students/:studentId/draft-schedule/credit-hours', advisingStaff, validate(studentIdParamSchema, 'params'), validate(termQuerySchema, 'query'), getCreditHours);

// Req 71 (Advisor / Coordinator): add an eligible, non-mandatory course to the draft
router.post('/students/:studentId/draft-schedule/courses', advisingStaff, validate(studentIdParamSchema, 'params'), validate(addCourseSchema), addCourse);

// Req 72 (Advisor / Coordinator): remove a non-mandatory course from the draft (no body -> the term
// comes in the query)
router.delete('/students/:studentId/draft-schedule/courses/:courseId', advisingStaff, validate(draftCourseParamSchema, 'params'), validate(termQuerySchema, 'query'), removeCourse);

export default router;
