// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as graduationPlansService from './graduation_plans.service.js';

// Req 103: the terms, limits and remaining courses the Advisor plans with
export const getPlanningOptions = asyncHandler(async (req, res) => {
  const planning = await graduationPlansService.getPlanningOptions(req.user, req.params.studentId, req.query);
  res.json({ planning });
});

// Req 103
export const createPlan = asyncHandler(async (req, res) => {
  const graduationPlan = await graduationPlansService.createPlan(req.user, req.body);
  res.status(201).json({ graduationPlan });
});

// Req 104
export const updatePlan = asyncHandler(async (req, res) => {
  const graduationPlan = await graduationPlansService.updatePlan(req.user, req.params.planId, req.body);
  res.json({ graduationPlan });
});

// Req 105
export const deletePlan = asyncHandler(async (req, res) => {
  await graduationPlansService.deletePlan(req.user, req.params.planId);
  res.status(204).end();
});

// Req 106
export const getPlan = asyncHandler(async (req, res) => {
  const graduationPlan = await graduationPlansService.getPlan(req.user, req.params.planId);
  res.json({ graduationPlan });
});

// Req 107
export const submitPlan = asyncHandler(async (req, res) => {
  const graduationPlan = await graduationPlansService.submitPlan(req.user, req.params.planId);
  res.json({ graduationPlan });
});
