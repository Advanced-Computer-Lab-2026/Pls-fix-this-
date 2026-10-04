import { Router } from 'express';
import {
  setOfferingStatus, 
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

const router = Router();

// Req 27 (Admin)
router.patch('/offerings/:offeringId/status', setOfferingStatus);

// Reqs 28, 29 (Coordinator)
router.get('/slots/available', listAvailableSlots);
router.post('/lecture-groups', createLectureGroup);
router.patch('/lecture-groups/:id', updateLectureGroup);
router.post('/tutorial-groups', createTutorialGroup);
router.patch('/tutorial-groups/:id', updateTutorialGroup);

// Req 30 (Coordinator)
router.post('/schedules/assign', assignStudents);

// Reqs 31–34, 49 (students)
router.get('/schedules/me', getMySchedule);
router.get('/schedules/me/courses', getMyCourses);
router.get('/schedules/me/courses/:courseCode', getMyCourseDetails);
router.get('/schedules/me/swap-groups', getMySwapGroups);
router.get('/schedules/me/pdf', downloadMySchedulePdf);

// Req 31 (Advisor / Coordinator / Admin)
router.get('/students/:studentId/schedule', getStudentSchedule);

export default router;