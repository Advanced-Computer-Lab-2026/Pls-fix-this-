// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as planRecoveryService from './plan_recovery.service.js';

// { recovery: null } until the student has an accepted graduation plan
export const getMine = asyncHandler(async (req, res) => {
  const recovery = await planRecoveryService.getMyRecovery(req.user);
  res.json({ recovery });
});

export const previewMine = asyncHandler(async (req, res) => {
  const recovery = await planRecoveryService.previewMyRecovery(req.user, req.body);
  res.json({ recovery });
});

export const saveMine = asyncHandler(async (req, res) => {
  const recovery = await planRecoveryService.saveMyRecovery(req.user, req.body);
  res.json({ recovery });
});

export const getForStudent = asyncHandler(async (req, res) => {
  const recovery = await planRecoveryService.getRecoveryForStudent(req.user, req.params.studentId);
  res.json({ recovery });
});
