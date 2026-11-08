// Controller: reads the request, calls the service, sends the response
import * as service from './activity-history.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/activity-history?action=reopened&from=2026-11-01&to=2026-11-30&page=1&limit=20
export const listActivity = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listActivity(req.query);
  res.json({ success: true, data: rows, pagination });
});

// GET /api/activity-history/students/58-1001  (req 123: one student's history, same filters)
export const listStudentActivity = asyncHandler(async (req, res) => {
  const { student, rows, pagination } = await service.listStudentActivity(req.params.studentId, req.query);
  res.json({ success: true, student, data: rows, pagination });
});
