// Controller: reads the request, calls the service, sends the response
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import * as advisingService from './advising.service.js';

export const listStudents = asyncHandler(async (req, res) => {
  const students = await advisingService.listAdvisingStudents(req.query);
  res.json({ students });
});

export const listAdvisors = asyncHandler(async (req, res) => {
  const advisors = await advisingService.listAdvisors();
  res.json({ advisors });
});

export const getStudent = asyncHandler(async (req, res) => {
  const student = await advisingService.getAdvisingStudent(req.params.studentId);
  res.json({ student });
});

export const getSummary = asyncHandler(async (req, res) => {
  const advisingSummary = await advisingService.getAdvisingSummary(req.params.studentId);
  res.json({ advisingSummary });
});

export const getMandatoryCandidates = asyncHandler(async (req, res) => {
  const mandatoryCandidates = await advisingService.getMandatoryCandidates(req.params.studentId);
  res.json({ mandatoryCandidates });
});
