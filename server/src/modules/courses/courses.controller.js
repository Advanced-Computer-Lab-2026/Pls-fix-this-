// Controller: reads the request, calls the service, sends the response
// No business rules and no database calls here.
// Express 5 forwards errors thrown in async handlers to the error handler, so no try/catch.
import * as service from './courses.service.js';

// POST /api/courses
export async function createCourse(req, res) {
  const course = await service.createCourse(req.body);
  res.status(201).json({ course });
}

// POST /api/courses/import (multipart form, CSV in the field "file")
export async function importCourses(req, res) {
  const result = await service.importCourses(req.file.buffer);
  res.json(result);
}

// GET /api/courses (optional filters in the query string)
export async function listCourses(req, res) {
  const courses = await service.listCourses(req.query);
  res.json({ courses });
}

// GET /api/courses/:id
export async function getCourse(req, res) {
  const course = await service.getCourse(req.params.id);
  res.json({ course });
}
