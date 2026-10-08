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
// Req 26 (delete)
import { checkSlotRemoval, checkGroupRemoval, isExtraMeeting } from './courseOfferings.rules.js';
// Study groups: structure, cross-course clashes, one offering per study group
import {
  groupKey,
  sharedEligibleGroups,
  checkEligibleGroups,
  isElective,
  checkStudyGroupStructure,
  lectureCoverage,
  knownGroupsFor,
  hasUnknownLectureStudents,
  findStudentClashes,
  describeStudentClash,
  describeElectiveClash,
  electiveStructureWarning,
} from './courseOfferings.rules.js';
// Team 4: which student schedules and group timetables use a slot (delete must not break them).
// The schedules service also imports this one; that's fine because both only call each other
// inside functions, never at the top of the file.
import { findSchedulesUsingSlots, checkSlotMove, removeSlotsFromSchedules } from '../schedules/schedules.service.js';
// Team 4's rule for "active or processed" schedules (Draft doesn't count), so delete and unpublish agree
import { blocksUnpublish } from '../publishing/publishing.rules.js';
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
  const problems = [
    ...checkEligibleGroups(data.eligibleGroups),
    ...checkNewOffering({ course, instructorIds: data.instructorIds, slots }),
  ];
  if (problems.length) throw new AppError(400, problems.join(', '));

  // 3. One offering per course, per term, per study group (409): a study group gets each course
  //    from one offering only, but a course can have separate offerings for different study groups
  const groupKeys = data.eligibleGroups.map(groupKey);
  const duplicate = await CourseOffering.findOne({ course: course._id, term: term._id, groupKeys: { $in: groupKeys } });
  if (duplicate) {
    const shared = sharedEligibleGroups(data.eligibleGroups, duplicate.eligibleGroups);
    throw new ConflictError(`${course.code} already has an offering for ${shared.join(', ')} in ${term.name}`);
  }

  // 4. Every instructor must exist in the seeded Instructor table (400)
  const instructors = await Instructor.find({ _id: { $in: data.instructorIds } }).select('_id');
  const missing = findMissingIds(data.instructorIds, instructors.map((i) => i._id));
  if (missing.length) throw new AppError(400, `Unknown instructor(s): ${missing.join(', ')}`);

  // 5. No room or instructor clash with slots already in this term (409)
  await assertNoTermClashes(slots, term._id);

  // 6. Study group checks: same structure as the study group's other offerings (400) and no
  //    clash for the same students across courses (409). Electives only get warnings.
  const studyGroupWarnings = await checkStudyGroups({ course, slots, term, eligibleGroups: data.eligibleGroups });

  // 7. Save the offering, its instructor links and its slots together:
  //    if any write fails, none of them are kept
  let offeringId;
  await mongoose.connection.transaction(async (session) => {
    const [offering] = await CourseOffering.create(
      [{ course: course._id, term: term._id, eligibleGroups: data.eligibleGroups, groupKeys, createdBy }],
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

  // 8. Warn (not block) about unusual but allowed things:
  //    the course is not normally given in this term's season, a group's meetings per week
  //    don't match the course's hours, or the study group checks found elective differences
  const warnings = [
    ...(isOfferedInSeason(course, term.season)
      ? []
      : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${term.season}`]),
    ...checkMeetingCounts(course, slots),
    ...studyGroupWarnings,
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

// Study group checks for a new offering, against the term's other offerings in the same semester
// (group numbers are unique per term + semester across majors, so only those can share students).
// Throws 400 for structure problems and 409 for student clashes of core courses;
// returns warnings for electives (and for lectures whose students can't be told apart).
async function checkStudyGroups({ course, slots, term, eligibleGroups }) {
  const semester = eligibleGroups[0].semester;
  const toSummary = (offering, offeringSlots) => ({
    code: offering.course.code,
    courseType: offering.course.courseType,
    majors: [...new Set(offering.eligibleGroups.map((g) => g.major))].sort(),
    semester,
    slots: offeringSlots,
  });

  // The term's offerings for this semester, oldest first (the first one sets a study group's structure)
  const offerings = await CourseOffering.find({ term: term._id, 'eligibleGroups.semester': semester })
    .populate('course', 'code courseType')
    .sort({ createdAt: 1 });
  const offeringSlots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) } }).populate('course', 'code');
  const existing = offerings.map((o) =>
    toSummary(o, offeringSlots.filter((s) => String(s.offering) === String(o._id)))
  );
  const mine = toSummary(
    { course, eligibleGroups },
    slots.map((slot) => ({ ...slot, course })) // so messages show the course code
  );

  const warnings = [];
  const elective = isElective(course);

  // 1. Structure (400; warnings for electives)
  const structureProblems = checkStudyGroupStructure(mine, existing);
  if (elective) warnings.push(...structureProblems.map((p) => electiveStructureWarning(p, course.code)));
  else if (structureProblems.length) throw new AppError(400, structureProblems.join(', '));

  // 2. The same students in two places at once (409; warnings when an elective is involved)
  const covers = new Map(
    [mine, ...existing].map((o) => [o, lectureCoverage(o, knownGroupsFor(o, existing.filter((e) => e !== o)))])
  );
  const clashes = findStudentClashes(mine, existing, covers);
  const blocking = clashes.filter((c) => !elective && !isElective(c.otherOffering));
  if (blocking.length) throw new ConflictError(blocking.map((c) => describeStudentClash(c, mine)).join(', '));
  warnings.push(...clashes.map((c) => describeElectiveClash(c, mine)));

  if (hasUnknownLectureStudents(mine)) {
    warnings.push(
      `${course.code} has several lecture groups but no tutorials or labs, so the system can't tell which ` +
        'students each lecture has: its lectures were not checked against other courses'
    );
  }
  return warnings;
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
  // A course can have one offering per study group, so ties are ordered by semester, then major
  const firstGroup = (s) => `${String(s.eligibleGroups[0]?.semester).padStart(2, '0')}-${s.eligibleGroups[0]?.major}`;
  summaries.sort((a, b) => a.course.code.localeCompare(b.course.code) || firstGroup(a).localeCompare(firstGroup(b)));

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

// --- Req 26: delete an offering or one of its slots ---

// Throws 409 if any of the slots is in use, i.e. has students (the requirement) or is planned
// into a group timetable. slots are Slot documents with course populated (for messages).
async function assertSlotsNotInUse(slots) {
  // 1. Students counted in the slot's seats
  const withStudents = slots.filter((slot) => slot.assignedCount > 0);
  if (withStudents.length) {
    const list = withStudents.map((slot) => `${describeSlot(slot)} (${slot.assignedCount} student(s))`).join(', ');
    throw new ConflictError(`Cannot delete: ${list} still have assigned students. Reassign or remove them first`);
  }

  // 2. Student schedules that contain the slot (Team 4). Only active or processed ones block
  //    (Ready for Student Review, Processed, Reopened): a Draft can still pick another group (TA)
  const schedules = await findSchedulesUsingSlots(slots.map((slot) => slot._id));
  const active = schedules.filter(blocksUnpublish);
  if (active.length) {
    const what = slots.length === 1 ? describeSlot(slots[0]) : 'these slots';
    throw new ConflictError(
      `Cannot delete: ${active.length} student schedule(s) (ready for review, processed or reopened) use ${what}. ` +
        'Reassign or remove those students first'
    );
  }

  // 3. Group timetables (templates) that use the slot, even before any student is assigned (Team 4)
  for (const slot of slots) {
    const { usedBy } = await checkSlotMove(slot._id);
    if (usedBy.length) {
      throw new ConflictError(
        `Cannot delete ${describeSlot(slot)}: it is in the timetable of ${usedBy.join(', ')}. Remove it from the group first`
      );
    }
  }
}

// Another core offering of the same study group (term + semester) that has this tutorial/lab group,
// for the "every core offering keeps the same groups" check. Returns { code, studyGroup } or null.
async function findOtherOfferingWithGroup(offering, groupNumber) {
  const semester = offering.eligibleGroups[0]?.semester;
  const others = await CourseOffering.find({
    term: offering.term,
    _id: { $ne: offering._id },
    'eligibleGroups.semester': semester,
  }).populate('course', 'code courseType');
  const core = others.filter((o) => !isElective(o.course));
  const slot = await Slot.findOne({
    offering: { $in: core.map((o) => o._id) },
    type: { $ne: 'Lecture' },
    groupNumber,
  });
  if (!slot) return null;
  const other = core.find((o) => String(o._id) === String(slot.offering));
  const majors = [...new Set(offering.eligibleGroups.map((g) => g.major))].sort();
  return { code: other.course.code, studyGroup: `${majors.join(' + ')} semester ${semester}` };
}

// Delete a whole offering: its slots, its instructor links and the offering, together
export async function deleteOffering(offeringId) {
  const offering = await CourseOffering.findById(offeringId).populate('course', 'code');
  if (!offering) throw new NotFoundError('Course offering not found');

  const slots = await Slot.find({ offering: offeringId }).populate('course', 'code');
  await assertSlotsNotInUse(slots);

  await mongoose.connection.transaction(async (session) => {
    // Only slots that still have no students: if one was assigned meanwhile, undo everything
    const { deletedCount } = await Slot.deleteMany({ offering: offeringId, assignedCount: 0 }, { session });
    if (deletedCount !== slots.length) {
      throw new ConflictError('Cannot delete: a student was assigned to one of its slots meanwhile. Try again');
    }
    await OfferingInstructor.deleteMany({ offering: offeringId }, { session });
    await CourseOffering.deleteOne({ _id: offeringId }, { session });
    // Draft schedules may still list these slots (drafts don't block a delete): remove them there too
    await removeSlotsFromSchedules(slots.map((slot) => slot._id), { session });
  });

  return { message: `${offering.course.code} offering deleted`, deletedSlots: slots.length };
}

// Delete one slot (one weekly meeting) of an offering
export async function deleteSlot(offeringId, slotId) {
  // 1. The offering and the slot exist, and the slot belongs to this offering (404)
  const offering = await CourseOffering.findById(offeringId).populate(
    'course',
    'code courseType lectureHours tutorialHours labHours'
  );
  if (!offering) throw new NotFoundError('Course offering not found');
  const slot = await Slot.findOne({ _id: slotId, offering: offeringId }).populate('course', 'code');
  if (!slot) throw new NotFoundError('Slot not found in this offering');
  const remaining = await Slot.find({ offering: offeringId, _id: { $ne: slotId } }).populate('course', 'code');

  // An extra weekly meeting: the course's hours call for fewer meetings than this group has
  // (e.g. lab hours 4 -> 2). Removing it only lowers how often the group meets, so it may go even
  // when students or group timetables use it: they keep the group's other meeting(s).
  const extraMeeting = isExtraMeeting(offering.course, slot, remaining);

  // 2. Not in use (409), unless it's an extra meeting
  if (!extraMeeting) await assertSlotsNotInUse([slot]);

  // 3. The offering must still make sense without it (409)
  const problems = checkSlotRemoval(offering.course, slot, remaining);
  const warnings = [];
  const other = slot.type === 'Lecture' ? null : await findOtherOfferingWithGroup(offering, slot.groupNumber);
  const groupProblem = checkGroupRemoval({
    course: offering.course,
    slot,
    remainingSlots: remaining,
    otherCode: other?.code,
    studyGroup: other?.studyGroup,
  });
  // Electives may have fewer groups (not every student takes them): only a warning
  if (groupProblem && isElective(offering.course)) warnings.push(electiveStructureWarning(groupProblem, offering.course.code));
  else if (groupProblem) problems.push(groupProblem);
  if (problems.length) throw new ConflictError(problems.join(', '));

  // 4. Delete the slot and remove it from every schedule and group timetable (Team 4), together.
  //    A normal delete only goes through if nobody was assigned meanwhile; an extra meeting goes anyway.
  let removedFrom;
  await mongoose.connection.transaction(async (session) => {
    const filter = extraMeeting ? { _id: slotId } : { _id: slotId, assignedCount: 0 };
    const { deletedCount } = await Slot.deleteOne(filter, { session });
    if (!deletedCount) throw new ConflictError(`Cannot delete ${describeSlot(slot)}: a student was assigned meanwhile`);
    removedFrom = await removeSlotsFromSchedules([slotId], { session });
  });

  // Allowed but worth knowing, e.g. a group now meets once a week although its hours call for twice
  warnings.push(...checkMeetingCounts(offering.course, remaining));
  return {
    message: extraMeeting
      ? `${describeSlot(slot)} deleted: an extra weekly meeting, so its students keep the group's other meeting(s)`
      : `${describeSlot(slot)} deleted`,
    // how many student schedules / group timetables listed it (drafts, or the extra meeting's users)
    removedFrom,
    warnings,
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
