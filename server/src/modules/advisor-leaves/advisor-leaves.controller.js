// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './advisor-leaves.service.js';

export const file = asyncHandler(async (req, res) => {
  res.status(201).json({ leave: await service.fileLeave(req.user, req.body) });
});

export const list = asyncHandler(async (req, res) => {
  res.json({ leaves: await service.listLeaves(req.query) });
});

export const mine = asyncHandler(async (req, res) => {
  res.json(await service.getMyLeave(req.user));
});

export const offers = asyncHandler(async (req, res) => {
  res.json({ offers: await service.listMyOffers(req.user) });
});

export const getOne = asyncHandler(async (req, res) => {
  res.json({ leave: await service.getLeave(req.params.id) });
});

export const availableAdvisors = asyncHandler(async (req, res) => {
  res.json({ advisors: await service.getAvailableAdvisors(req.params.id) });
});

export const suggestedGroups = asyncHandler(async (req, res) => {
  res.json({ groups: await service.getSuggestedGroups(req.params.id) });
});

export const setGroups = asyncHandler(async (req, res) => {
  res.json({ leave: await service.setGroups(req.user, req.params.id, req.body) });
});

export const accept = asyncHandler(async (req, res) => {
  res.json({ offers: await service.respond(req.user, req.params.id, req.params.groupId, true) });
});

export const decline = asyncHandler(async (req, res) => {
  res.json({ offers: await service.respond(req.user, req.params.id, req.params.groupId, false) });
});

export const end = asyncHandler(async (req, res) => {
  res.json({ leave: await service.endLeave(req.params.id, req.user.id) });
});

export const extend = asyncHandler(async (req, res) => {
  res.json({ leave: await service.extendLeave(req.params.id, req.body) });
});

export const returnSeen = asyncHandler(async (req, res) => {
  res.json(await service.markReturnSeen(req.user, req.params.id));
});

export const report = asyncHandler(async (req, res) => {
  res.json({ report: await service.getReport(req.user, req.params.id) });
});
