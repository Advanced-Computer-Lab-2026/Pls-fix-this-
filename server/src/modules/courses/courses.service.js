// Service: all business logic; the only file that uses the model
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import Course from './courses.model.js';
import { checkNewCourse, findMissingCodes, calcCreditHours, termTiming } from './courses.rules.js';
// Other modules are used only through their services (guide convention 2).
// courseOfferings.service also imports this file; that's fine because both only call
// each other inside functions, never at the top of the file.
import { findOfferings, findSlots, deleteOffering } from '../courseOfferings/courseOfferings.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';

// Deleted courses stay in the database (for their past offerings) but are hidden everywhere else
const ACTIVE = { deletedAt: null };

// data is the validated body: codes are already cleaned up by courses.validation.js
export async function createCourse(data) {
  // 1. University rules (pure checks, no database)
  const problems = checkNewCourse(data);
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 2. The course code must not already be in the catalogue.
  //    A deleted course with this code is brought back below instead (same course, new data)
  const existing = await Course.findOne({ code: data.code });
  if (existing && !existing.deletedAt) {
    throw new AppError(409, `Course ${data.code} already exists`);
  }

  // 3. Every prerequisite must already exist; convert codes to ids
  const prereqs = await Course.find({ code: { $in: data.prerequisites }, ...ACTIVE }).select('_id code');
  const missing = findMissingCodes(data.prerequisites, prereqs.map((p) => p.code));
  if (missing.length) throw new AppError(400, `Unknown prerequisite(s): ${missing.join(', ')}`);

  // 4. Save, storing prerequisites as references
  //    creditHours is never taken from the client: always calculated here from the hours
  const fields = {
    ...data,
    creditHours: calcCreditHours(data),
    prerequisites: prereqs.map((p) => p._id),
  };
  let course;
  if (existing) {
    // Restore the deleted course: same id, so its past offerings stay linked to it
    existing.set({ ...fields, deletedAt: null });
    course = await existing.save();
  } else {
    course = await Course.create(fields);
  }

  // 5. Return prerequisites as { code, name } instead of bare ids
  return course.populate('prerequisites', 'code name');
}

// The catalogue sorted by code; every filter is optional, so no filters = whole catalogue
export async function listCourses({ courseType, major, offeringSeason, search } = {}) {
  const filter = { ...ACTIVE };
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
  const course = await Course.findOne({ _id: id, ...ACTIVE }).populate('prerequisites', 'code name');
  if (!course) throw new NotFoundError('Course not found');
  return course;
}

// Req 21: delete a course. Its past offerings are kept as history, so the course itself is
// only marked deleted (soft delete). The administrator was already warned by the frontend
// if other courses list it as a prerequisite.
export async function deleteCourse(id) {
  // 1. The course must exist and not be deleted already (404)
  const course = await Course.findOne({ _id: id, ...ACTIVE });
  if (!course) throw new NotFoundError('Course not found');

  // 2. Its offerings, by when their term runs (past, ongoing or upcoming)
  const offerings = await findOfferings({ courseId: course._id });
  const withTerms = await Promise.all(
    offerings.map(async (offering) => {
      const term = await getTermById(offering.term._id);
      return { offering, term, timing: termTiming(term) };
    })
  );

  // 3. An ongoing offering blocks the delete (409)
  const ongoing = withTerms.filter((o) => o.timing === 'ongoing');
  if (ongoing.length) {
    const terms = ongoing.map((o) => o.term.name).join(', ');
    throw new ConflictError(`${course.code} has an ongoing offering in ${terms} and can't be deleted`);
  }

  // 4. Upcoming offerings with assigned students block it too. Checked for all of them
  //    before deleting anything, so nothing is deleted when the answer is no (409)
  const upcoming = withTerms.filter((o) => o.timing === 'upcoming');
  const upcomingIds = new Set(upcoming.map((o) => String(o.offering._id)));
  const slots = await findSlots({ courseId: course._id });
  const busy = new Set(
    slots
      .filter((slot) => slot.assignedCount > 0 && upcomingIds.has(String(slot.offering._id)))
      .map((slot) => String(slot.offering._id))
  );
  if (busy.size) {
    const terms = upcoming.filter((o) => busy.has(String(o.offering._id))).map((o) => o.term.name);
    throw new ConflictError(
      `${course.code} has assigned students in its ${terms.join(', ')} offering(s). Reassign or remove them first`
    );
  }

  // 5. Delete the upcoming offerings with the offerings module's own delete (req 26), which
  //    also checks student schedules and group timetables. Past offerings are kept.
  let deletedOfferings = 0;
  for (const { offering, term } of upcoming) {
    try {
      await deleteOffering(offering._id);
      deletedOfferings += 1;
    } catch (err) {
      if (deletedOfferings === 0 || !(err instanceof AppError)) throw err;
      throw new ConflictError(
        `Deleted ${deletedOfferings} of ${upcoming.length} upcoming offerings; the ${term.name} offering ` +
          `can't be deleted: ${err.message}. ${course.code} was kept`
      );
    }
  }

  // 6. Remove it from other courses' prerequisites, then mark it deleted
  const dependents = await Course.find({ prerequisites: course._id, ...ACTIVE }).select('code');
  await Course.updateMany({ prerequisites: course._id }, { $pull: { prerequisites: course._id } });
  course.deletedAt = new Date();
  await course.save();

  return {
    message: `${course.code} deleted`,
    deletedOfferings,
    removedFromPrerequisitesOf: dependents.map((c) => c.code).sort(),
  };
}

// --- Used by other modules (they call these instead of importing the model) ---

// code is already in the standard form ("CSEN 401"), e.g. from the exported code rule.
// Deleted courses are not found, so no new offerings can be created for them
export async function getCourseByCode(code) {
  const course = await Course.findOne({ code, ...ACTIVE });
  if (!course) throw new NotFoundError(`Course ${code} not found`);
  return course;
}

// Several courses by id, sorted by code. Ids that don't exist are simply not returned,
// so callers can compare lengths to detect missing ones.
// Deleted courses are included: callers use this for history (e.g. past offerings)
export async function getCoursesByIds(courseIds) {
  return Course.find({ _id: { $in: courseIds } }).sort({ code: 1 });
}
