// Controller: reads the request, calls the service, sends the response
import * as service from './exams.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// --- Exam schedule (administrator, coordinator) ---

// GET /api/exams?termId=&kind=
export const listExams = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listExams(req.query) });
});

// POST /api/exams
export const createExam = asyncHandler(async (req, res) => {
  res.status(201).json({ success: true, data: await service.createExam(req.user, req.body) });
});

// PATCH /api/exams/:id
export const updateExam = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.updateExam(req.params.id, req.body) });
});

// DELETE /api/exams/:id
export const deleteExam = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.deleteExam(req.params.id) });
});

// GET /api/exams/clash-report?termId=&kind=
export const getClashReport = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getClashReport(req.query) });
});

// GET /api/exams/swap-check?firstId=&secondId=
export const checkSwap = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.checkSwap(req.query) });
});

// POST /api/exams/swap
export const swapExams = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.swapExams(req.body) });
});

// POST /api/exams/publish
export const publishSchedule = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.publishSchedule(req.user, req.body) });
});

// POST /api/exams/run-reminders
export const runReminders = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.runClashReminders() });
});

// --- Clash cases ---

// GET /api/exams/clashes?termId=&kind=&status=
export const listCases = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listCases(req.user, req.query) });
});

// GET /api/exams/clashes/:id
export const getCase = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getCase(req.user, req.params.id) });
});

// POST /api/exams/clashes/:id/choice
export const chooseOption = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.chooseOption(req.user, req.params.id, req.body) });
});

// PATCH /api/exams/clashes/:id/withdraw
export const withdrawChoice = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.withdrawChoice(req.user, req.params.id) });
});

// PATCH /api/exams/clashes/:id/decision
export const decideCase = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.decideCase(req.user, req.params.id, req.body) });
});

// --- Timetable ---

// GET /api/exams/timetable?termId=&studentId=
export const getTimetable = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.getTimetable(req.user, req.query) });
});

// GET /api/exams/timetable/pdf?termId=&studentId=
export const downloadTimetablePdf = asyncHandler(async (req, res) => {
  const timetable = await service.getTimetable(req.user, req.query);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="exam-timetable-${timetable.student.studentId}.pdf"`);
  service.writeTimetablePdf(timetable, res);
});
