// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './eligible-courses.service.js';

// GET /api/eligible-courses/:studentId?termId= (req 70)
export const getEligibleCourses = asyncHandler(async (req, res) => {
  res.json(await service.getEligibleCourses(req.user, req.params.studentId, req.query.termId));
});
