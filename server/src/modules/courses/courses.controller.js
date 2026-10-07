// Controller: reads the request, calls the service, sends the response
// No business rules and no database calls here.
// Express 5 forwards errors thrown in async handlers to the error handler, so no try/catch.
import * as service from './courses.service.js';

// POST /api/courses
export async function createCourse(req, res) {
  const course = await service.createCourse(req.body);
  res.status(201).json({ course });
}
