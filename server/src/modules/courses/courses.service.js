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

// The catalogue sorted by code; every filter is optional, so no filters = whole catalogue
export async function listCourses({ courseType, major, offeringSeason, search } = {}) {
  const filter = {};
  if (courseType) filter.courseType = courseType;
  if (major) filter['recommendedFor.major'] = major;
  if (offeringSeason) filter.offeringSeasons = offeringSeason;
  if (search) {
    // Escape regex characters so the search text is matched literally
    const text = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ code: text }, { name: text }];
  }
  return Course.find(filter).sort({ code: 1 }).populate('prerequisites', 'code name');
}

// One course with all its details
export async function getCourse(id) {
  const course = await Course.findById(id).populate('prerequisites', 'code name');
  if (!course) throw new NotFoundError('Course not found');
  return course;
}
