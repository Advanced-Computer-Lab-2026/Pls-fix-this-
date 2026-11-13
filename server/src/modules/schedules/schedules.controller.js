// Controller: reads the request, calls the service, sends the response
import * as service from './schedules.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';


// Reqs 28, 29
export const listAvailableSlots = asyncHandler(async (req, res) => {
  const { termId, major, semester, type } = req.query;
  // query values arrive as text; the service filters by a numeric semester
  const slots = await service.listAvailableSlots({ termId, major, semester: Number(semester), type });
  res.json({ slots });
});

export const listGroupFreePeriods = asyncHandler(async (req, res) => {
  const { termId, major, semester } = req.query;
  const result = await service.listGroupFreePeriods({ termId, major, semester: semester && Number(semester) });
  res.json(result);
});

export const getSlotMoveOptions = asyncHandler(async (req, res) => {
  const { day, startTime, endTime } = req.query;
  const result = await service.checkSlotMove(req.params.id, day && { day, startTime, endTime });
  res.json(result);
});

export const createLectureGroup = asyncHandler(async (req, res) => {
  const lectureGroup = await service.createLectureGroup(req.body, req.user.id);
  res.status(201).json({ lectureGroup });
});

// Req 29
export const listTemplates = asyncHandler(async (req, res) => {
  const { termId, major, semester } = req.query;
  const result = await service.listTemplates({ termId, major, semester: semester && Number(semester) });
  res.json(result);
});

export const updateLectureGroup = asyncHandler(async (req, res) => {
  const lectureGroup = await service.updateLectureGroup(req.params.id, req.body, req.user.id);
  res.json({ lectureGroup });
});

export const createTutorialGroup = asyncHandler(async (req, res) => {
  const tutorialGroup = await service.createTutorialGroup(req.body, req.user.id);
  res.status(201).json({ tutorialGroup });
});

export const updateTutorialGroup = asyncHandler(async (req, res) => {
  const tutorialGroup = await service.updateTutorialGroup(req.params.id, req.body, req.user.id);
  res.json({ tutorialGroup });
});

export const deleteLectureGroup = asyncHandler(async (req, res) => {
  res.json(await service.deleteLectureGroup(req.params.id));
});

export const deleteTutorialGroup = asyncHandler(async (req, res) => {
  res.json(await service.deleteTutorialGroup(req.params.id));
});

// Req 30
// Req 30
export const assignStudents = asyncHandler(async (req, res) => {
  const result = await service.assignStudents(req.body, req.user.id);
  res.json(result);
});


// Req 31
export const getMySchedule = asyncHandler(async (req, res) => {
  const schedule = await service.getScheduleView(req.user.id, req.query.termId, req.user);
  res.json({ schedule });
});

export const getStudentSchedule = asyncHandler(async (req, res) => {
  const schedule = await service.getScheduleView(req.params.studentId, req.query.termId, req.user);
  res.json({ schedule });
});

// Req 32
export const getMyCourses = asyncHandler(async (req, res) => {
  const result = await service.getMyCourses(req.user, req.query.termId);
  res.json(result);
});

// Req 33
export const getMyCourseDetails = asyncHandler(async (req, res) => {
  const result = await service.getMyCourseDetails(req.user, req.params.courseCode, req.query.termId);
  res.json(result);
});

// Req 34
export const getMySwapGroups = asyncHandler(async (req, res) => {
  const result = await service.getMySwapGroups(req.user);
  res.json(result);
});

// Req 49
export const downloadMySchedulePdf = asyncHandler(async (req, res) => {
  // Load first, so a 404 or 409 is sent as JSON before any PDF bytes go out
  const schedule = await service.getMyProcessedSchedule(req.user, req.query.termId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="schedule-${schedule.student.studentId}.pdf"`);
  service.writeSchedulePdf(schedule, res);
});


// Req 62
export const openDraftSchedule = asyncHandler(async (req, res) => {
  const result = await service.openDraftSchedule(req.params.studentId, req.body.termId, req.user);
  res.status(result.created ? 201 : 200).json(result)});
// Req 81
export const processSchedule = asyncHandler(async (req, res) => {
  const schedule = await service.processSchedule(req.params.id, req.user);
  res.json({ schedule });
});

// Req 82
export const reopenSchedule = asyncHandler(async (req, res) => {
  const schedule = await service.reopenSchedule(req.params.id, req.body.reason, req.user);
  res.json({ schedule });
}); 
