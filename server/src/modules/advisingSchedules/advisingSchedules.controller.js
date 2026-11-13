// Controller: reads the request, calls the service, sends the response
import * as service from './advisingSchedules.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 62
export const openDraftSchedule = asyncHandler(async (req, res) => {
  const result = await service.openDraftSchedule(req.params.studentId, req.body.termId, req.user);
  res.status(result.created ? 201 : 200).json(result);
});

// Req 71
export const addCourse = asyncHandler(async (req, res) => {
  const result = await service.addCourse(req.params.studentId, req.body.termId, req.body.offeringId, req.user);
  res.status(201).json(result);
});


