// Controller: reads the request, calls the service, sends the response
import * as service from './swaps.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 35
export const submitSwapRequest = asyncHandler(async (req, res) => {
  const request = await service.submitSwapRequest(req.user, req.body);
  res.status(201).json({ request });
});

// Req 38
export const listMySwapRequests = asyncHandler(async (req, res) => {
  res.json(await service.listMySwapRequests(req.user));
});

// Req 39
export const withdrawSwapRequest = asyncHandler(async (req, res) => {
  const request = await service.withdrawSwapRequest(req.user, req.params.id);
  res.json({ request });
});

// Req 37
export const completeSwapRequest = asyncHandler(async (req, res) => {
  res.json(await service.completeSwapRequest(req.user, req.params.id, req.body));
});

// Req 36
export const listOpenSwapRequests = asyncHandler(async (req, res) => {
  res.json(await service.listOpenSwapRequests(req.user));
});

// Double swap: every direct and double path the student can take now
export const listSwapPaths = asyncHandler(async (req, res) => {
  res.json(await service.listSwapPaths(req.user));
});

// Double swap: complete a two-step path
export const completeDoubleSwap = asyncHandler(async (req, res) => {
  res.json(await service.completeDoubleSwap(req.user, req.body));
});
