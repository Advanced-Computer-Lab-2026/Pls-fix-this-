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

// GET /api/extra-hours-requests/mandatory-courses?studentId=&termId=  (req 83: mandatory courses to ask for)
export const listMandatoryCourses = asyncHandler(async (req, res) => {
  const courses = await service.listMandatoryCourses(req.user, req.query);
  res.json({ success: true, data: courses });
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

// GET /api/extra-hours-requests/mine  (req 95: a student's or an Advisor's own requests)
export const listMyRequests = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listMyRequests(req.user) });
});

// GET /api/extra-hours-requests/:id/history  (req 95: status and decision history)
export const getHistory = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getHistory(req.user, req.params.id) });
});

// PATCH /api/extra-hours-requests/:id/withdraw  (req 96: Advisor withdraws a pending request)
export const withdrawRequest = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.withdrawRequest(req.user, req.params.id) });
});

// GET /api/extra-hours-requests/eligibility?studentId=&termId=  (req 83: before the Advisor picks courses)
export const getRequestEligibility = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getRequestEligibility(req.user, req.query) });
});
