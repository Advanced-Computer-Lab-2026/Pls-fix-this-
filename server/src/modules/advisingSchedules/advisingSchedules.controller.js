// Controller: reads the request, calls the service, sends the response
import * as service from './advisingSchedules.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 62
export const openDraftSchedule = asyncHandler(async (req, res) => {
  const result = await service.openDraftSchedule(req.params.studentId, req.body.termId, req.user);
  res.status(201).json(result);
});

// Req 74: Resume
export const getDraft = asyncHandler(async (req, res) => {
  const result = await service.getDraft(req.params.studentId, req.query.termId, req.user);
  res.json(result);
});

// Req 74: Save
export const saveDraft = asyncHandler(async (req, res) => {
  const result = await service.saveDraft(req.params.studentId, req.body.termId, req.user);
  res.json(result);
});

// Req 80: the issues, read-only
export const getReadiness = asyncHandler(async (req, res) => {
  res.json(await service.getReadiness(req.params.studentId, req.query.termId, req.user));
});

// Req 80
export const markReady = asyncHandler(async (req, res) => {
  const result = await service.markReady(req.params.studentId, req.body.termId, req.user);
  res.json(result);
});

// Req 73
export const getCreditHours = asyncHandler(async (req, res) => {
  const result = await service.getCreditHours(req.params.studentId, req.query.termId, req.user);
  res.json(result);
});

// Req 71
export const addCourse = asyncHandler(async (req, res) => {
  const result = await service.addCourse(req.params.studentId, req.body.termId, req.body.offeringId, req.user);
  res.status(201).json(result);
});

// Req 72
export const removeCourse = asyncHandler(async (req, res) => {
  const result = await service.removeCourse(req.params.studentId, req.query.termId, req.params.courseId, req.user);
  res.json(result);
});


