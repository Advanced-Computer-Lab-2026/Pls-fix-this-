// Controller: reads the request, calls the service, sends the response
import * as service from './schedules.service.js';

// Req 27
export const setOfferingStatus = async (req, res) => {
  res.json({ message: 'setOfferingStatus: not done yet' });
};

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
export const getMySchedule = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ message: 'Not logged in' });
    const schedule = await service.getScheduleView(req.user._id, req.query.termId, req.user);
    res.json({ schedule });
  } catch (err) {
    next(err);
  }
};

export const getStudentSchedule = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ message: 'Not logged in' });
    const schedule = await service.getScheduleView(req.params.studentId, req.query.termId, req.user);
    res.json({ schedule });
  } catch (err) {
    next(err);
  }
};
// Req 32
export const getMyCourses = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ message: 'Not logged in' });
    const result = await service.getMyCourses(req.user, req.query.termId);
    res.json(result);
  } catch (err) {
    next(err);   // sends the error to app.js's error handler
  }
};

// Req 33
export const getMyCourseDetails = async (req, res) => {
  res.json({ message: 'getMyCourseDetails: not done yet' });
};

// Req 34
export const getMySwapGroups = async (req, res) => {
  res.json({ message: 'getMySwapGroups: not done yet' });
};

// Req 49
export const downloadMySchedulePdf = async (req, res) => {
  res.json({ message: 'downloadMySchedulePdf: not done yet' });
};