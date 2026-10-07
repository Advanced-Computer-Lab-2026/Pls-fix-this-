// Service: all business logic; the only file that uses the model
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import Course from './courses.model.js';
import { checkNewCourse, findMissingCodes, calcCreditHours } from './courses.rules.js';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';

// data is the validated body: codes are already cleaned up by courses.validation.js
export async function createCourse(data) {
  // 1. University rules (pure checks, no database)
  const problems = checkNewCourse(data);
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 2. The course code must not already be in the catalogue
  if (await Course.exists({ code: data.code })) {
    throw new AppError(409, `Course ${data.code} already exists`);
  }

  // 3. Every prerequisite must already exist; convert codes to ids
  const prereqs = await Course.find({ code: { $in: data.prerequisites } }).select('_id code');
  const missing = findMissingCodes(data.prerequisites, prereqs.map((p) => p.code));
  if (missing.length) throw new AppError(400, `Unknown prerequisite(s): ${missing.join(', ')}`);

  // 4. Save, storing prerequisites as references
  //    creditHours is never taken from the client: always calculated here from the hours
  const course = await Course.create({
    ...data,
    creditHours: calcCreditHours(data),
    prerequisites: prereqs.map((p) => p._id),
  });

  // 5. Return prerequisites as { code, name } instead of bare ids
  return course.populate('prerequisites', 'code name');
}

// --- Used by other modules (they call these instead of importing the model) ---

// code is already in the standard form ("CSEN 401"), e.g. from the exported code rule
export async function getCourseByCode(code) {
  const course = await Course.findOne({ code });
  if (!course) throw new NotFoundError(`Course ${code} not found`);
  return course;
}

// Several courses by id, sorted by code. Ids that don't exist are simply not returned,
// so callers can compare lengths to detect missing ones.
export async function getCoursesByIds(courseIds) {
  return Course.find({ _id: { $in: courseIds } }).sort({ code: 1 });
}
