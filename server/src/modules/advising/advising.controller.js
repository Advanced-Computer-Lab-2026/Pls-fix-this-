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

export const getMandatorySelection = asyncHandler(async (req, res) => {
  const mandatorySelection = await advisingService.getMandatorySelection(req.user, req.params.studentId, req.query.termId);
  res.json({ mandatorySelection });
});

export const selectMandatoryCourses = asyncHandler(async (req, res) => {
  const mandatorySelection = await advisingService.selectMandatoryCourses(req.user, req.params.studentId, req.body);
  res.json({ mandatorySelection });
});

export const getMandatoryCandidates = asyncHandler(async (req, res) => {
  const mandatoryCandidates = await advisingService.getMandatoryCandidates(req.params.studentId);
  res.json({ mandatoryCandidates });
});

export const getBachelorProject = asyncHandler(async (req, res) => {
  const bachelorProject = await advisingService.getBachelorProject(req.user, req.params.studentId);
  res.json({ bachelorProject });
});

export const addBachelorProject = asyncHandler(async (req, res) => {
  const bachelorProject = await advisingService.addBachelorProject(req.user, req.params.studentId, req.body);
  res.status(201).json({ bachelorProject });
});
