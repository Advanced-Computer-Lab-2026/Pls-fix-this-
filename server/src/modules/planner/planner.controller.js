// Controller: reads the request, calls the service, sends the response
import * as service from './planner.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

export const getMySemesterLoad = asyncHandler(async (req, res) => {
  res.json({ semesterLoad: await service.getSemesterLoad(req.user) });
});
