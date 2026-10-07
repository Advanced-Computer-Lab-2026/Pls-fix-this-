// Service: all business logic; the only files that use this module's models
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import mongoose from 'mongoose';
import CourseOffering from './courseOfferings.model.js';
import Slot from './slots.model.js';
import OfferingInstructor from './offeringInstructors.model.js';
import Instructor from './instructors.model.js';
import {
  checkNewOffering,
  findSlotClashes,
  describeClash,
  findMissingIds,
  isOfferedInSeason,
  calcRemainingCapacity,
} from './courseOfferings.rules.js';
// Other modules are used only through their services (guide convention 2)
import { getCourseByCode } from '../courses/courses.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';

// Req 22: create a course offering with its lecture, tutorial and lab slots
// data is the validated body; createdBy is the logged-in administrator's id
export async function createOffering(data, createdBy) {
  // 1. The course and the term must exist (404)
  const course = await getCourseByCode(data.courseCode);
  const term = await getTermById(data.termId);

  // The API calls it instructorId; the Slot model calls it instructor
  const slots = data.slots.map(({ instructorId, ...slot }) => ({ ...slot, instructor: instructorId }));

  // 2. University rules (pure checks, no database) (400)
  const problems = checkNewOffering({ course, instructorIds: data.instructorIds, slots });
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 3. One offering per course per term (409)
  if (await CourseOffering.exists({ course: course._id, term: term._id })) {
    throw new ConflictError(`${course.code} already has an offering in ${term.name}`);
  }

  // 4. Every instructor must exist in the seeded Instructor table (400)
  const instructors = await Instructor.find({ _id: { $in: data.instructorIds } }).select('_id');
  const missing = findMissingIds(data.instructorIds, instructors.map((i) => i._id));
  if (missing.length) throw new AppError(400, `Unknown instructor(s): ${missing.join(', ')}`);

  // 5. No room or instructor clash with slots already in this term (409)
  await assertNoTermClashes(slots, term._id);

  // 6. Save the offering, its instructor links and its slots together:
  //    if any write fails, none of them are kept
  let offeringId;
  await mongoose.connection.transaction(async (session) => {
    const [offering] = await CourseOffering.create(
      [{ course: course._id, term: term._id, eligibleGroups: data.eligibleGroups, createdBy }],
      { session }
    );
    offeringId = offering._id;

    await OfferingInstructor.insertMany(
      data.instructorIds.map((instructor) => ({ offering: offeringId, instructor })),
      { session }
    );
    await Slot.insertMany(
      slots.map((slot) => ({ ...slot, offering: offeringId, term: term._id, course: course._id })),
      { session }
    );
  });

  // 7. Warn (not block) when the course is not normally given in this term's season
  const warnings = isOfferedInSeason(course, term.season)
    ? []
    : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${term.season}`];

  return { offering: await getOfferingDetails(offeringId), warnings };
}

// Throws 409 if any of the slots clash (same room or instructor, overlapping times)
// with slots already in the term. Reused by "update a slot" (req 25).
// excludeIds: slots to ignore, e.g. the slot being updated (it can't clash with itself)
async function assertNoTermClashes(slots, termId, excludeIds = []) {
  // Only slots on the same days can clash, so only those are loaded (uses the term + day index)
  const days = [...new Set(slots.map((slot) => slot.day))];
  const termSlots = await Slot.find({ term: termId, day: { $in: days }, _id: { $nin: excludeIds } })
    .populate('course', 'code');
  const clashes = findSlotClashes(slots, termSlots);
  if (clashes.length) throw new ConflictError(clashes.map(describeClash).join(', '));
}

// One offering with its course, term, instructors and slots, ready for the API
// (also reusable for "view an offering's details and slots")
export async function getOfferingDetails(offeringId) {
  const offering = await CourseOffering.findById(offeringId)
    .populate('course', 'code name creditHours')
    .populate('term', 'academicYear season');
  if (!offering) throw new NotFoundError('Course offering not found');

  const links = await OfferingInstructor.find({ offering: offeringId }).populate('instructor', 'name email');
  const slots = await Slot.find({ offering: offeringId })
    .populate('instructor', 'name email')
    .sort({ type: 1, groupNumber: 1 });

  return {
    ...offering.toObject(),
    instructors: links.map((link) => link.instructor),
    // Derived values are computed, never stored
    slots: slots.map((slot) => ({ ...slot.toObject(), remainingCapacity: calcRemainingCapacity(slot) })),
  };
}
