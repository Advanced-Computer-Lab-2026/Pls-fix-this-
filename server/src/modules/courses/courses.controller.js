// Controller: reads the request, calls the service, sends the response
// No business rules and no database calls here.
// Express 5 forwards errors thrown in async handlers to the error handler, so no try/catch.
import * as service from './courses.service.js';

// POST /api/courses
export async function createCourse(req, res) {
  const course = await service.createCourse(req.body);
  res.status(201).json({ course });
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

// GET /api/courses/:id/offerings-to-adjust?lectureHours=&tutorialHours=&labHours=
export async function getOfferingsToAdjust(req, res) {
  const proposed = {};
  for (const key of ['lectureHours', 'tutorialHours', 'labHours']) {
    if (req.query[key] !== undefined) proposed[key] = Number(req.query[key]);
  }
  res.json(await service.getOfferingsToAdjust(req.params.id, proposed));
}

// PATCH /api/courses/:id
export async function updateCourse(req, res) {
  // 409 while an offering does not match new hours; { course, offeringsToAdjust } once saved
  res.json(await service.updateCourse(req.params.id, req.body));
}

// DELETE /api/courses/:id
export async function deleteCourse(req, res) {
  res.json(await service.deleteCourse(req.params.id));
}

// POST /api/courses/import (?dryRun=true to only check the file)
// Express 5 re-reads req.query on every access, so dryRun is compared as the raw text here
export async function importCourses(req, res) {
  const result = await service.importCourses(req.body.csv, { dryRun: req.query.dryRun === 'true' });
  // Rows with problems: 400 with every row's problems, nothing imported
  res.status(result.valid ? 200 : 400).json(result);
}
