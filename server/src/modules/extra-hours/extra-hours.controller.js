// Controller: reads the request, calls the service, sends the response
import * as service from './extra-hours.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/extra-hours-requests?studentId=58-10&page=1&limit=20  (reqs 84, 85)
export const listRequests = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listRequests(req.query);
  res.json({ success: true, data: rows, pagination });
});

// GET /api/extra-hours-requests/:id  (req 84: open one request's details)
export const getRequest = asyncHandler(async (req, res) => {
  const request = await service.getRequest(req.params.id);
  res.json({ success: true, data: request });
});

// POST /api/extra-hours-requests  (req 83: an Advisor submits a request)
export const createRequest = asyncHandler(async (req, res) => {
  const request = await service.createRequest(req.user, req.body);
  res.status(201).json({ success: true, data: request });
});

// PATCH /api/extra-hours-requests/:id/decision  (req 87: Coordinator approves or rejects)
export const decideRequest = asyncHandler(async (req, res) => {
  const request = await service.decideRequest(req.user, req.params.id, req.body);
  res.json({ success: true, data: request });
});

// GET /api/extra-hours-requests/filter-options  (req 86: values for the filter dropdowns)
export const getFilterOptions = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getFilterOptions() });
});
