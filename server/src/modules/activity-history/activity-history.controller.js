// Controller: reads the request, calls the service, sends the response
import * as service from './activity-history.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// GET /api/activity-history?search=&action=&from=&to=&page=&limit=  (reqs 123-125)
export const listActivity = asyncHandler(async (req, res) => {
  const { rows, pagination } = await service.listActivity(req.query);
  res.json({ success: true, data: rows, pagination });
});

// GET /api/activity-history/students/58-1001  (req 123: one student's history, same search and filters)
export const listStudentActivity = asyncHandler(async (req, res) => {
  const { student, rows, pagination } = await service.listStudentActivity(req.params.studentId, req.query);
  res.json({ success: true, student, data: rows, pagination });
});

// The file is built first, so a 404 or 400 is still sent as JSON before any file bytes
function sendFile(res, file) {
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
  file.write(res);
}

// GET /api/activity-history/export?format=pdf|csv&...  (req 126)
export const exportActivity = asyncHandler(async (req, res) => {
  sendFile(res, await service.exportActivity(req.query));
});

// GET /api/activity-history/students/58-1001/export?format=pdf|csv&...  (req 126)
export const exportStudentActivity = asyncHandler(async (req, res) => {
  sendFile(res, await service.exportStudentActivity(req.params.studentId, req.query));
});