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
  describeSlot,
  OFFERING_STATUSES,
  checkMeetingCounts,
} from './courseOfferings.rules.js';
// Req 23 (view offerings of a term)
import { countGroupsByType } from './courseOfferings.rules.js';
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

  // 7. Warn (not block) about unusual but allowed things:
  //    the course is not normally given in this term's season, or a group's meetings
  //    per week don't match the course's hours
  const warnings = [
    ...(isOfferedInSeason(course, term.season)
      ? []
      : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${term.season}`]),
    ...checkMeetingCounts(course, slots),
  ];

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

// Req 23: the offerings of one term, as a summary list to pick from (details: getOfferingDetails)
// status (optional): only 'draft' or only 'published' offerings
export async function listOfferingsForTerm(termId, { status } = {}) {
  // 1. The term must exist (404), so a wrong id isn't mistaken for "no offerings"
  const term = await getTermById(termId);

  // 2. The term's offerings, then their instructors and slots in one query each (not one per offering)
  const query = { term: term._id };
  if (status) query.status = status;
  const offerings = await CourseOffering.find(query).populate('course', 'code name creditHours');
  const offeringIds = offerings.map((offering) => offering._id);
  const links = await OfferingInstructor.find({ offering: { $in: offeringIds } }).populate('instructor', 'name email');
  const slots = await Slot.find({ offering: { $in: offeringIds } }).select('offering type groupNumber');

  // 3. One summary per offering, sorted by course code
  const summaries = offerings.map((offering) => {
    const mine = (doc) => String(doc.offering) === String(offering._id);
    return {
      _id: offering._id,
      course: offering.course,
      status: offering.status,
      eligibleGroups: offering.eligibleGroups,
      instructors: links.filter(mine).map((link) => link.instructor),
      groupCounts: countGroupsByType(slots.filter(mine)),
    };
  });
  summaries.sort((a, b) => a.course.code.localeCompare(b.course.code));

  return {
    term: { _id: term._id, name: term.name, academicYear: term.academicYear, season: term.season },
    offerings: summaries,
  };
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

// --- Used by other modules (they call these instead of importing the models) ---

// What every slot read returns alongside the slot: its course (with hours, so callers can check
// which components it has), instructor, and offering (status, term, eligible groups)
const SLOT_POPULATE = [
  { path: 'course', select: 'code name creditHours lectureHours tutorialHours labHours' },
  { path: 'instructor', select: 'name email' },
  { path: 'offering', select: 'status term eligibleGroups' },
];

// A slot as other modules receive it: plain object + computed remainingCapacity
function toSlotResult(slot) {
  return { ...slot.toObject(), remainingCapacity: calcRemainingCapacity(slot) };
}

// One offering as a Mongoose document (404 if missing)
export async function getOfferingById(offeringId) {
  const offering = await CourseOffering.findById(offeringId);
  if (!offering) throw new NotFoundError('Course offering not found');
  return offering;
}

// Req 27 (Team 4): publish or unpublish an offering. Team 4 checks its own rules first
// (e.g. unpublishing is blocked while slots are in active schedules), then calls this.
// publishedAt / publishedBy record the latest publish and are kept on unpublish.
export async function setOfferingStatus(offeringId, status, userId) {
  if (!OFFERING_STATUSES.includes(status)) {
    throw new AppError(400, `status must be one of ${OFFERING_STATUSES.join(', ')}`);
  }
  const offering = await getOfferingById(offeringId);
  offering.status = status;
  if (status === 'published') {
    offering.publishedAt = new Date();
    offering.publishedBy = userId;
  }
  return offering.save();
}

// Offerings matching a filter, with their course (code, name, hours) and term
// filter (all optional): { termId, courseId, status, major, semester }
//   major + semester: only offerings that list that group in eligibleGroups
//   (e.g. "what can CSEN semester 4 take this term?" when building a template, req 28)
export async function findOfferings(filter = {}) {
  const query = {};
  if (filter.termId) query.term = filter.termId;
  if (filter.courseId) query.course = filter.courseId;
  if (filter.status) query.status = filter.status;
  if (filter.major && filter.semester != null) {
    query.eligibleGroups = { $elemMatch: { major: filter.major, semester: filter.semester } };
  } else if (filter.major) {
    query['eligibleGroups.major'] = filter.major;
  }

  return CourseOffering.find(query)
    .populate('course', 'code name creditHours lectureHours tutorialHours labHours')
    .populate('term', 'academicYear season')
    .sort({ createdAt: 1 });
}

// Ids of all slots (every lecture, tutorial and lab meeting) of one offering.
// Lighter than findSlots when only the ids are needed (e.g. req 27's unpublish check).
// An offering with no slots (or that doesn't exist) gives an empty list.
export async function getSlotIdsByOffering(offeringId) {
  return Slot.distinct('_id', { offering: offeringId });
}

// Slots by id, populated, with remainingCapacity. Ids that don't exist are simply not
// returned, so callers can compare lengths to detect missing ones.
export async function findSlotsByIds(slotIds) {
  const slots = await Slot.find({ _id: { $in: slotIds } }).populate(SLOT_POPULATE);
  return slots.map(toSlotResult);
}

// Slots matching a filter, populated, with remainingCapacity (e.g. for /slots/available)
// filter (all optional): { termId, offeringId, courseId, type, day }
// options: publishedOnly - only slots of published offerings
//          withSeats     - only slots with assignedCount < maxCapacity
export async function findSlots(filter = {}, { publishedOnly = false, withSeats = false } = {}) {
  const query = {};
  if (filter.termId) query.term = filter.termId;
  if (filter.offeringId) query.offering = filter.offeringId;
  if (filter.courseId) query.course = filter.courseId;
  if (filter.type) query.type = filter.type;
  if (filter.day) query.day = filter.day;
  if (withSeats) query.$expr = { $lt: ['$assignedCount', '$maxCapacity'] };

  if (publishedOnly) {
    const offeringFilter = { status: 'published' };
    if (filter.termId) offeringFilter.term = filter.termId;
    if (filter.offeringId) offeringFilter._id = filter.offeringId;
    const published = await CourseOffering.find(offeringFilter).select('_id');
    query.offering = { $in: published.map((offering) => offering._id) };
  }

  const slots = await Slot.find(query).populate(SLOT_POPULATE).sort({ course: 1, type: 1, groupNumber: 1 });
  return slots.map(toSlotResult);
}

// Req 30 (Team 4): take one seat in each slot. Each update only succeeds if the slot still
// has room (assignedCount < maxCapacity), so two users can never take the last seat.
// Pass { session } and call it inside a transaction: if any slot is full (409) or missing (404),
// the error rolls back the seats already taken in that transaction.
export async function reserveSeats(slotIds, { session } = {}) {
  for (const slotId of slotIds) {
    const { modifiedCount } = await Slot.updateOne(
      { _id: slotId, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
      { $inc: { assignedCount: 1 } },
      { session }
    );
    if (!modifiedCount) {
      const slot = await Slot.findById(slotId).session(session ?? null).populate('course', 'code');
      if (!slot) throw new NotFoundError(`Slot ${slotId} not found`);
      throw new ConflictError(`${describeSlot(slot)} is full`);
    }
  }
}

// Req 30 (Team 4): give back one seat in each slot (never below 0). Same transaction advice.
export async function releaseSeats(slotIds, { session } = {}) {
  for (const slotId of slotIds) {
    const { modifiedCount } = await Slot.updateOne(
      { _id: slotId, assignedCount: { $gt: 0 } },
      { $inc: { assignedCount: -1 } },
      { session }
    );
    if (!modifiedCount) {
      const slot = await Slot.findById(slotId).session(session ?? null).populate('course', 'code');
      if (!slot) throw new NotFoundError(`Slot ${slotId} not found`);
      throw new ConflictError(`${describeSlot(slot)} has no assigned students to release`);
    }
  }
}
