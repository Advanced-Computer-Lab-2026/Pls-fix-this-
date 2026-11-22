// Controller: reads the request, calls the service, sends the response
import * as service from './slot-changes.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 40
export const requestSlotChange = asyncHandler(async (req, res) => {
  const request = await service.requestSlotChange(req.user, req.body);
  res.status(201).json({ request });
});

// Req 43
export const listSlotChangeRequests = asyncHandler(async (req, res) => {
  const requests = await service.listSlotChangeRequests(req.user, req.query);
  res.json({ requests });
});

// Req 46
export const getSlotChangeRequest = asyncHandler(async (req, res) => {
  const request = await service.getSlotChangeRequest(req.user, req.params.id);
  res.json({ request });
});

// Req 47
export const getSlotChangeAlternatives = asyncHandler(async (req, res) => {
  res.json(await service.getSlotChangeAlternatives(req.user, req.params.id));
});

// Req 48
export const decideSlotChange = asyncHandler(async (req, res) => {
  const request = await service.decideSlotChange(req.user, req.params.id, req.body);
  res.json({ request });
});

// Req 41
export const listMySlotChangeRequests = asyncHandler(async (req, res) => {
  res.json(await service.listMySlotChangeRequests(req.user));
});

// Req 42
export const withdrawSlotChange = asyncHandler(async (req, res) => {
  const request = await service.withdrawSlotChange(req.user, req.params.id);
  res.json({ request });
});
