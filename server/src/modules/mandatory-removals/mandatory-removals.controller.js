// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as removalService from './mandatory-removals.service.js';

export const create = asyncHandler(async (req, res) => {
  const removalRequest = await removalService.createRemovalRequest(req.user, req.body);
  res.status(201).json({ removalRequest });
});

export const listForStudent = asyncHandler(async (req, res) => {
  const { removalRequests, canRequest } = await removalService.listStudentRemovalRequests(
    req.user,
    req.params.studentId
  );
  res.json({ removalRequests, canRequest });
});

// Req 64: which reasons apply to one mandatory course
export const reasons = asyncHandler(async (req, res) => {
  const reasons = await removalService.getRemovalReasons(req.params.studentId, req.query.courseCode);
  res.json({ reasons });
});

export const list = asyncHandler(async (req, res) => {
  const removalRequests = await removalService.listRemovalRequests(req.query);
  res.json({ removalRequests });
});

export const decide = asyncHandler(async (req, res) => {
  const removalRequest = await removalService.decideRemovalRequest(req.user, req.params.id, req.body);
  res.json({ removalRequest });
});

export const getOne = asyncHandler(async (req, res) => {
  const removalRequest = await removalService.getRemovalRequest(req.params.id);
  res.json({ removalRequest });
});
