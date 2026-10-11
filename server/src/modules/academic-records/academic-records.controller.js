// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as service from './academic-records.service.js';

// Req 54
export const getAcademicHistory = asyncHandler(async (req, res) => {
  res.json(await service.getAcademicHistory(req.user, req.params.studentId));
});

// Req 55: years the student attended, for the year selector
export const listAttendedYears = asyncHandler(async (req, res) => {
  res.json({ years: await service.listAttendedYears(req.user, req.params.studentId) });
});

// Req 55
export const getTranscript = asyncHandler(async (req, res) => {
  res.json(await service.getTranscript(req.user, req.params.studentId, req.query.year));
});

// Req 56
export const downloadTranscriptPdf = asyncHandler(async (req, res) => {
  const { studentId } = req.params;
  const { year } = req.query;
  // Load first so permission/404 errors become JSON before any PDF bytes are sent
  const transcript = await service.getTranscript(req.user, studentId, year);
  res.setHeader('Content-Type', 'application/pdf');
  // A file name cannot hold "/", so 2023/2024 becomes 2023-2024
  const fileYear = year.replace('/', '-');
  res.setHeader('Content-Disposition', `attachment; filename="transcript-${studentId}-${fileYear}.pdf"`);
  service.writeTranscriptPdf(transcript, res);
});
