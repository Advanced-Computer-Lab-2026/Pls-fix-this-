// Service: all business logic; the only file that uses the model
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import Course from './courses.model.js';
import {
  checkNewCourse,
  findMissingCodes,
  calcCreditHours,
  findPrerequisiteCycle,
} from './courses.rules.js';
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

// changes is the validated body: only the fields the administrator wants to change
export async function updateCourse(id, changes) {
  const course = await Course.findById(id).populate('prerequisites', 'code');
  if (!course) throw new NotFoundError('Course not found');

  // 1. University rules on the course as it would look after the update
  //    (one changed field can break a rule together with the stored ones)
  const merged = {
    ...course.toObject(),
    prerequisites: course.prerequisites.map((p) => p.code),
    ...changes,
  };
  const problems = checkNewCourse(merged);
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 2. A new code must not belong to another course
  if (changes.code && changes.code !== course.code && (await Course.exists({ code: changes.code }))) {
    throw new AppError(409, `Course ${changes.code} already exists`);
  }

  // 3. New prerequisites must exist and must not create a loop; convert codes to ids
  const update = { ...changes, creditHours: calcCreditHours(merged) };
  if (changes.prerequisites) {
    const prereqs = await Course.find({ code: { $in: changes.prerequisites } }).select('_id code');
    const missing = findMissingCodes(changes.prerequisites, prereqs.map((p) => p.code));
    if (missing.length) throw new AppError(400, `Unknown prerequisite(s): ${missing.join(', ')}`);

    await assertNoPrerequisiteLoop(course._id, prereqs.map((p) => p._id), merged.code);
    update.prerequisites = prereqs.map((p) => p._id);
  }

  // 4. Save; creditHours is always recalculated from the hours, never taken from the client
  course.set(update);
  await course.save();
  return course.populate('prerequisites', 'code name');
}

// Loads which course needs which and asks the rules whether the new prerequisites close a loop
async function assertNoPrerequisiteLoop(courseId, prerequisiteIds, courseCode) {
  const courses = await Course.find().select('code prerequisites').lean();
  const graph = new Map(courses.map((c) => [String(c._id), c.prerequisites.map(String)]));

  const loop = findPrerequisiteCycle(String(courseId), prerequisiteIds.map(String), graph);
  if (!loop) return;

  // Show codes instead of ids; this course may be getting a new code in the same update
  const codes = new Map(courses.map((c) => [String(c._id), c.code]));
  codes.set(String(courseId), courseCode);
  throw new AppError(400, `Prerequisite loop: ${loop.map((id) => codes.get(id)).join(' -> ')}`);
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
