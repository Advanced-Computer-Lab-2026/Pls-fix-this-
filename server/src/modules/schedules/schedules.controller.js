// Controller: reads the request, calls the service, sends the response
import * as service from './schedules.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';


// Reqs 28, 29
export const listAvailableSlots = async (req, res) => {
  res.json({ message: 'listAvailableSlots: not done yet' });
};

export const createLectureGroup = async (req, res) => {
  res.json({ message: 'createLectureGroup: not done yet' });
};

export const updateLectureGroup = async (req, res) => {
  res.json({ message: 'updateLectureGroup: not done yet' });
};

export const createTutorialGroup = async (req, res) => {
  res.json({ message: 'createTutorialGroup: not done yet' });
};

export const updateTutorialGroup = async (req, res) => {
  res.json({ message: 'updateTutorialGroup: not done yet' });
};

// Req 30
export const assignStudents = async (req, res) => {
  res.json({ message: 'assignStudents: not done yet' });
};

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
export const downloadMySchedulePdf = async (req, res) => {
  res.json({ message: 'downloadMySchedulePdf: not done yet' });
};