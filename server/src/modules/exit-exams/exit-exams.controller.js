// Controller: reads the request, calls the service, sends the response
import * as service from './exit-exams.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// POST /api/exit-exam-requests  (req 108: an Advisor submits a request)
export const createRequest = asyncHandler(async (req, res) => {
  const request = await service.createRequest(req.user, req.body);
  res.status(201).json({ success: true, data: request });
});

// GET /api/exit-exam-requests?studentId=58-10&decision=Pending&page=1&limit=20
export const listRequests = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listRequests(req.query);
  res.json({ success: true, data: rows, pagination });
});

// GET /api/exit-exam-requests/mine  (req 115: the student's requests, status and Coordinator response)
export const listMyRequests = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listMyRequests(req.user) });
});

// GET /api/exit-exam-requests/:id
export const getRequest = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getRequest(req.params.id) });
});

// PATCH /api/exit-exam-requests/:id/decision  (req 109: Coordinator approves or rejects)
export const decideRequest = asyncHandler(async (req, res) => {
  const request = await service.decideRequest(req.user, req.params.id, req.body);
  res.json({ success: true, data: request });
});

// GET /api/exit-exam-requests/eligibility?studentId=  (req 108: before the Advisor fills the form in)
export const getRequestEligibility = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getRequestEligibility(req.user, req.query) });
});
