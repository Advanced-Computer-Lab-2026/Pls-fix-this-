// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './eligible-courses.service.js';

// GET /api/eligible-courses/:studentId?termId= (req 70)
export const getEligibleCourses = asyncHandler(async (req, res) => {
  res.json(await service.getEligibleCourses(req.user, req.params.studentId, req.query.termId));
});

// GET /api/eligible-courses/:studentId/slots?termId=&courseCode= (req 75)
export const getCourseSlots = asyncHandler(async (req, res) => {
  res.json(await service.getCourseSlots(req.user, req.params.studentId, req.query));
});

// POST /api/eligible-courses/:studentId/assignments (req 76)
export const assignCourseSlots = asyncHandler(async (req, res) => {
  res.status(201).json(await service.assignCourseSlots(req.user, req.params.studentId, req.body));
});

// PATCH /api/eligible-courses/:studentId/assignments (req 77)
export const changeCourseSlots = asyncHandler(async (req, res) => {
  res.json(await service.changeCourseSlots(req.user, req.params.studentId, req.body));
});

// GET /api/eligible-courses/:studentId/validation?termId= (req 79)
export const getScheduleValidation = asyncHandler(async (req, res) => {
  res.json(await service.getScheduleValidation(req.user, req.params.studentId, req.query.termId));
});

// POST /api/eligible-courses/:studentId/assignments/remove (req 78)
export const removeCourseSlots = asyncHandler(async (req, res) => {
  res.json(await service.removeCourseSlots(req.user, req.params.studentId, req.body));
});
