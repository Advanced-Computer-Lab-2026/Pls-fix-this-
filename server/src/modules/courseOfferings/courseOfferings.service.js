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
import { checkSlotRemoval, isExtraMeeting } from './courseOfferings.rules.js';
// Adjusting an offering to its course's hours
import { findMeetingChanges, pickMeetingsToRemove, allGucTimes, newSlotProblems } from './courseOfferings.rules.js';
// Study groups: one offering per course and study group, and which sections the study group's
// other offerings still lack
import { groupKey, sharedEligibleGroups, checkEligibleGroups, checkGroupsMatchCourse, findMissingGroups, assignSlotMajors } from './courseOfferings.rules.js';
// A semester's groups, per major: every core course of a major has the same ones (electives and
// humanities may differ)
import { isFlexibleCourse, majorPartition, checkMajorGroups, partitionText, sectionMajor } from './courseOfferings.rules.js';
// Req 25 (add a slot): a core course's new tutorial group must exist in its semester
import { missingSemesterGroupMessage, removeSemesterGroupMessage } from './courseOfferings.rules.js';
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
// Req 24 (duplicate offerings into another term)
import { checkDuplicateTerms, planOfferingCopies, copySlotFields, findCopyConflicts } from './courseOfferings.rules.js';
import { listTerms } from '../academicTerms/academicTerms.service.js';
// One course for several semesters at once (one offering per semester, created together)
import { checkSemesterParts, findPartClashes, describePart } from './courseOfferings.rules.js';

// The five GUC periods of a teaching day, for modules that lay out a week (e.g. the schedule PDF, req 49)
export { GUC_SLOTS } from './courseOfferings.rules.js';

// Req 22: create a course offering with its lecture, tutorial and lab slots
// data is the validated body; createdBy is the logged-in administrator's id
export async function createOffering(data, createdBy) {
  // 1. The course and the term must exist (404)
  const course = await getCourseByCode(data.courseCode);
  const term = await getTermById(data.termId);

  // The API calls it instructorId; the Slot model calls it instructor
  // Each tutorial and lab section is for one of the offering's majors (filled in when there is only one)
  const withMajors = assignSlotMajors(
    data.slots.map(({ instructorId, ...slot }) => ({ ...slot, instructor: instructorId })),
    data.eligibleGroups
  );
  const slots = withMajors.slots;

  // 2. University rules (pure checks, no database) (400)
  const problems = [
    ...checkEligibleGroups(data.eligibleGroups),
    ...checkGroupsMatchCourse(course, data.eligibleGroups),
    ...checkNewOffering({ course, instructorIds: data.instructorIds, slots }),
    ...withMajors.problems,
  ];
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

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

  // 6. The same groups as the study group's other core offerings this term (400): across a semester
  //    every core course has the same lecture groups and tutorial groups, split the same way.
  //    Electives may differ (not every student takes them): only a warning. Checked when an offering
  //    is created; groups added later (a growing cohort) go through the details page's "Add them".
  //    Which students attend which sections is still decided in the schedule templates (Team 4).
  const structureWarnings = await checkGroupStructure({ course, slots, termId: term._id, eligibleGroups: data.eligibleGroups });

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
  //    the course is not normally given in this term's season, or a group's meetings per week
  //    don't match the course's hours
  const warnings = [
    ...(isOfferedInSeason(course, term.season)
      ? []
      : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${term.season}`]),
    ...checkMeetingCounts(course, slots),
    ...structureWarnings,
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
  if (clashes.length) throw new ConflictError(clashes.map(describeClash).join(', '), clashes.map(describeClash));
}

// Reqs 22 and 25: every instructor, A-Z, in the same { _id, name, email } shape an offering's
// instructors have, so a picker can preselect an offering's current instructors
export async function listInstructors() {
  return Instructor.find().select('name email').sort({ name: 1 }).lean();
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

// --- Req 22: a semester's groups, per major ---
const majorsOf = (eligibleGroups) => [...new Set(eligibleGroups.map((g) => g.major))];

// The course that set each major's groups this semester: the oldest core (not elective, not humanities)
// offering of the term for that major and semester that has tutorial groups for it. Returns
// { [major]: { offeringId, code, name, partition } | null }. excludeCourseId: the course being created
// (its own other offerings never count).
export async function findMajorReferences({ termId, semester, majors, excludeCourseId = null }) {
  const offerings = await CourseOffering.find({ term: termId, 'eligibleGroups.semester': Number(semester) })
    .populate('course', 'code name courseType')
    .sort({ createdAt: 1 })
    .lean();
  const candidates = offerings.filter(
    (o) => !isFlexibleCourse(o.course) && (!excludeCourseId || String(o.course._id) !== String(excludeCourseId))
  );
  const slots = await Slot.find({ offering: { $in: candidates.map((o) => o._id) }, type: { $ne: 'Lecture' } })
    .select('offering type groupNumber lectureGroup major')
    .lean();
  const references = {};
  for (const major of majors) {
    references[major] = null;
    for (const o of candidates) {
      if (!o.eligibleGroups.some((g) => g.major === major && g.semester === Number(semester))) continue;
      const partition = majorPartition(
        slots.filter((sl) => String(sl.offering) === String(o._id)),
        major,
        majorsOf(o.eligibleGroups)
      );
      if (partition.length) {
        references[major] = { offeringId: o._id, code: o.course.code, name: o.course.name, partition };
        break;
      }
    }
  }
  return references;
}

// GET /group-structure?termId=&semester=&majors=CSEN,DMET&courseCode=: for the New offering form, the
// groups each major must have and the course that set them (null: this course sets them)
export async function getGroupStructure({ termId, semester, majors, courseCode }) {
  await getTermById(termId);
  const course = courseCode ? await getCourseByCode(courseCode) : null;
  const list = String(majors).split(',').map((m) => m.trim()).filter(Boolean);
  const references = await findMajorReferences({ termId, semester, majors: list, excludeCourseId: course?._id });
  return {
    semester: Number(semester),
    flexible: isFlexibleCourse(course),
    majors: list.map((major) => ({
      major,
      reference: references[major] && { offeringId: references[major].offeringId, code: references[major].code, name: references[major].name },
      partition: references[major]?.partition ?? [],
      text: references[major] ? partitionText(references[major].partition) : null,
    })),
  };
}

// A new offering has, for each of its majors, the groups the first core course of that major set this
// semester (400 for a core course; warnings for an elective or humanities course, which may differ).
// label (optional): which part of a multi-semester create, put before each message.
async function checkGroupStructure({ course, slots, termId, eligibleGroups, label = '' }) {
  const semester = eligibleGroups[0].semester;
  const majors = majorsOf(eligibleGroups);
  const references = await findMajorReferences({ termId, semester, majors, excludeCourseId: course._id });
  const mine = Object.fromEntries(majors.map((major) => [major, majorPartition(slots, major, majors)]));
  const problems = checkMajorGroups({ code: course.code, semester, mine, references }).map((problem) => (label ? `${label}: ${problem}` : problem));
  if (!problems.length) return [];
  if (isFlexibleCourse(course)) {
    return problems.map((problem) => `${problem} ${course.code} is ${course.courseType === 'huma' ? 'a humanities course' : 'an elective'}: not every student takes it, so this is only a warning`);
  }
  throw new AppError(400, problems.join(' '), problems);
}

// The group numbers a section's major and semester already has this term, in this offering (slots)
// and the other courses of the same term, major and semester. Sorted, no repeats. A core course may
// catch up with a group another course has (e.g. from "Add them"); a brand-new one goes through
// POST /add-group.
//   numbers: tutorial/lab group numbers; lectures: lecture group numbers (lectures, and the lecture
//   groups tutorials and labs belong to)
async function semesterGroupNumbers(offering, slots, newSlot) {
  const majors = majorsOf(offering.eligibleGroups);
  const major = sectionMajor(newSlot, majors);
  const semester = offering.eligibleGroups[0]?.semester;
  const others = await CourseOffering.find({
    term: offering.term._id ?? offering.term,
    _id: { $ne: offering._id },
    eligibleGroups: { $elemMatch: { major, semester } },
  }).select('_id eligibleGroups').lean();
  const otherSlots = await Slot.find({ offering: { $in: others.map((o) => o._id) } }).lean();
  const numbers = new Set();
  const lectures = new Set();
  const add = (sl, slotMajors) => {
    if (sl.type === 'Lecture') return lectures.add(Number(sl.groupNumber));
    if (sectionMajor(sl, slotMajors) !== major) return null;
    numbers.add(Number(sl.groupNumber));
    if (sl.lectureGroup != null) lectures.add(Number(sl.lectureGroup));
    return null;
  };
  for (const sl of slots) add(sl, majors);
  for (const sl of otherSlots) add(sl, majorsOf(others.find((o) => String(o._id) === String(sl.offering)).eligibleGroups));
  const sorted = (set) => [...set].sort((a, b) => a - b);
  return { major, semester, numbers: sorted(numbers), lectures: sorted(lectures) };
}

// Req 25 (add a slot): for a core course, why a new meeting can't be added because its group isn't
// one the semester has (a new group goes into every core course at once), or null. A lecture group is
// only checked once the semester has lecture groups; skipped while the section's major isn't known.
async function semesterGroupProblem({ offering, course, slots, type, groupNumber, major }) {
  if (isFlexibleCourse(course)) return null;

  // A lecture has no major (the offering's majors share it): checked against every one of them
  if (type === 'Lecture') {
    const majors = majorsOf(offering.eligibleGroups);
    const known = await Promise.all(majors.map((m) => semesterGroupNumbers(offering, slots, { major: m })));
    const existing = [...new Set(known.flatMap((k) => k.lectures))].sort((a, b) => a - b);
    if (!existing.length) return null;
    const semester = known[0]?.semester;
    const message = missingSemesterGroupMessage({
      courseCode: course.code, major: majors.join(' and '), semester, groupNumber, existing, kind: 'lecture',
    });
    return message && { message, major: majors[0], semester, kind: 'lecture' };
  }

  const known = await semesterGroupNumbers(offering, slots, { major });
  if (!known.major) return null;
  const message = missingSemesterGroupMessage({
    courseCode: course.code, major: known.major, semester: known.semester, groupNumber, existing: known.numbers, kind: 'tutorial',
  });
  return message && { message, major: known.major, semester: known.semester, kind: 'tutorial' };
}

// The core offerings of a major in a semester that have tutorial groups (they must all keep the same
// groups), and the flexible ones (they may), oldest first
async function semesterOfferings({ termId, major, semester }) {
  const offerings = await CourseOffering.find({
    term: termId,
    eligibleGroups: { $elemMatch: { major, semester: Number(semester) } },
  })
    .populate('course', 'code name courseType lectureHours tutorialHours labHours')
    .sort({ createdAt: 1 });
  const slots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) } }).lean();
  return offerings.map((offering) => {
    const mine = slots.filter((sl) => String(sl.offering) === String(offering._id));
    return {
      offering,
      slots: mine,
      partition: majorPartition(mine, major, majorsOf(offering.eligibleGroups)),
      flexible: isFlexibleCourse(offering.course),
    };
  });
}

// Every tutorial/lab group number the semester uses in the term, any major (numbers are shared)
async function usedGroupNumbers(termId, semester) {
  const offerings = await CourseOffering.find({ term: termId, 'eligibleGroups.semester': Number(semester) }).select('_id').lean();
  const slots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) }, type: { $ne: 'Lecture' } }).select('groupNumber').lean();
  return [...new Set(slots.map((sl) => Number(sl.groupNumber)))];
}

// GET /semester-groups?termId=&major=&semester=: the courses that need a new tutorial group of this
// major (every core one with tutorial groups) and the ones that may take it (electives, humanities)
export async function getSemesterGroups({ termId, major, semester }) {
  await getTermById(termId);
  const list = await semesterOfferings({ termId, major, semester });
  const withGroups = list.filter((o) => o.partition.length);
  const reference = withGroups.find((o) => !o.flexible) ?? null;
  const allGroups = await usedGroupNumbers(termId, semester);
  // The lecture group numbers the courses use (their lectures, and the lecture groups their tutorials
  // and labs belong to): a new lecture group takes the next one
  const lectureNumbers = withGroups.flatMap((o) =>
    o.slots.map((sl) => (sl.type === 'Lecture' ? sl.groupNumber : sl.lectureGroup)).filter((n) => n != null).map(Number)
  );
  // The lecture number each of this major's lecture groups has in the courses (partition order): with
  // majors sharing a course the numbers are shared too, so DMET's only lecture group may be Lecture 2
  // (looked up in every course of the semester: a course without lectures stores none)
  const lectureOfGroup = (groups) =>
    Number(
      withGroups
        .flatMap((o) => o.slots)
        .find((sl) => sl.type !== 'Lecture' && groups.includes(Number(sl.groupNumber)) && sl.lectureGroup != null)?.lectureGroup
    ) || null;
  const ownLectures = (reference?.partition ?? []).map(lectureOfGroup);
  return {
    major,
    semester: Number(semester),
    partition: reference?.partition ?? [],
    lectureNumbers: ownLectures,
    // lecture numbers the other majors' lecture groups use in the shared courses
    // (only when this major's own numbers are known; otherwise nothing can be told apart)
    otherLectureNumbers: ownLectures.some((n) => n == null)
      ? []
      : [...new Set(lectureNumbers)].filter((n) => !ownLectures.includes(n)).sort((a, b) => a - b),
    setBy: reference ? reference.offering.course.code : null,
    // the next free group number of the semester (numbers are shared by the semester's majors)
    nextGroupNumber: Math.max(0, ...allGroups) + 1,
    // every group number the semester already uses, so the page can warn before the course steps
    usedGroupNumbers: [...allGroups].sort((a, b) => a - b),
    // the number a new lecture group gets (Manage groups → "A new lecture group")
    nextLectureGroup: Math.max(0, ...lectureNumbers) + 1,
    offerings: withGroups.map((o) => ({
      offeringId: o.offering._id,
      course: { code: o.offering.course.code, name: o.offering.course.name, courseType: o.offering.course.courseType },
      required: !o.flexible,
      partition: o.partition,
      // the new group's meetings a week, from the course's hours (2 hours = one meeting)
      needs: {
        Tutorial: Math.ceil((o.offering.course.tutorialHours ?? 0) / 2),
        Lab: Math.ceil((o.offering.course.labHours ?? 0) / 2),
        // only when the new group starts a new lecture group: that lecture's meetings a week
        Lecture: Math.ceil((o.offering.course.lectureHours ?? 0) / 2),
      },
    })),
  };
}

// POST /add-group: one new tutorial group of a major, added to every core course of the semester at
// once (and to the electives / humanities courses picked), all saved together or none.
//   { termId, major, semester, withGroup (a group of the lecture group it joins), groupNumber,
//     offerings: [{ offeringId, slots: [{ type, day, startTime, endTime, room, instructorId, maxCapacity }] }] }
export async function addGroupToSemester(data) {
  const term = await getTermById(data.termId);
  const list = await semesterOfferings({ termId: term._id, major: data.major, semester: data.semester });
  const withGroups = list.filter((o) => o.partition.length);
  const problems = [];

  // 1. Every core course of the major takes the new group; only courses of this major and semester
  const asked = new Map(data.offerings.map((o) => [String(o.offeringId), o]));
  const missing = withGroups.filter((o) => !o.flexible && !asked.has(String(o.offering._id)));
  if (missing.length) {
    problems.push(`Every core course of ${data.major} ${data.semester} must get the new group: ${missing.map((o) => o.offering.course.code).join(', ')} missing`);
  }
  for (const id of asked.keys()) {
    if (!withGroups.some((o) => String(o.offering._id) === id)) problems.push(`Offering ${id} is not a course of ${data.major} ${data.semester} with tutorial groups`);
  }

  // 2. A group number the semester doesn't use yet (numbers are shared by the semester's majors)
  if ((await usedGroupNumbers(term._id, data.semester)).includes(Number(data.groupNumber))) {
    problems.push(`Group ${data.groupNumber} already exists in semester ${data.semester}`);
  }
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

  // 3. Each course's new meetings: the lecture group they attend there, and the create rules.
  //    With newLectureGroup the group starts a new lecture group: each course also gets that lecture
  //    (its lectures are checked first, so the tutorials and labs can belong to it)
  const newLecture = data.newLectureGroup != null;
  const prepared = [];
  for (const entry of data.offerings) {
    const o = withGroups.find((x) => String(x.offering._id) === String(entry.offeringId));
    const majors = majorsOf(o.offering.eligibleGroups);
    let lectureGroup;
    if (newLecture) {
      lectureGroup = Number(data.newLectureGroup);
      const taken = o.slots.some((sl) => (sl.type === 'Lecture' ? sl.groupNumber : sl.lectureGroup) === lectureGroup);
      if (taken) {
        problems.push(`${o.offering.course.code} already has lecture group ${lectureGroup}`);
        continue;
      }
    } else {
      const anchor = o.slots.find((sl) => sl.type !== 'Lecture' && sl.groupNumber === Number(data.withGroup) && sectionMajor(sl, majors) === data.major);
      if (!anchor) {
        problems.push(`${o.offering.course.code} has no group ${data.withGroup} for ${data.major}, so the new group's lecture group can't be found`);
        continue;
      }
      lectureGroup = anchor.lectureGroup;
    }
    const instructorIds = (await OfferingInstructor.find({ offering: o.offering._id }).select('instructor').lean()).map((l) => l.instructor);
    const existing = o.slots.map((sl) => ({ ...sl, course: { code: o.offering.course.code } }));
    const added = [];
    const lecturesFirst = [...entry.slots].sort((a, b) => (a.type === 'Lecture' ? 0 : 1) - (b.type === 'Lecture' ? 0 : 1));
    for (const raw of lecturesFirst) {
      const { instructorId, ...fields } = raw;
      if (fields.type === 'Lecture' && !newLecture) {
        problems.push(`${o.offering.course.code}: a lecture is only added with a new lecture group`);
        continue;
      }
      // A lecture is shared by the lecture group (no major of its own); tutorials and labs are the major's
      const newSlot =
        fields.type === 'Lecture'
          ? { ...fields, instructor: instructorId, groupNumber: lectureGroup }
          : { ...fields, instructor: instructorId, groupNumber: Number(data.groupNumber), lectureGroup, major: data.major };
      const slotProblems = newSlotProblems({
        course: o.offering.course,
        instructorIds,
        slots: [...existing, ...added],
        newSlot: { ...newSlot, course: { code: o.offering.course.code } },
      });
      problems.push(...slotProblems.map((pr) => `${o.offering.course.code}: ${pr}`));
      added.push({ ...newSlot, course: { code: o.offering.course.code } });
    }
    const types = new Set(added.map((sl) => sl.type));
    for (const type of ['Tutorial', 'Lab']) {
      const need = type === 'Tutorial' ? o.offering.course.tutorialHours : o.offering.course.labHours;
      if (need > 0 && !types.has(type)) problems.push(`${o.offering.course.code} needs a ${type.toLowerCase()} for group ${data.groupNumber}`);
    }
    if (newLecture && o.offering.course.lectureHours > 0 && !types.has('Lecture')) {
      problems.push(`${o.offering.course.code} needs a lecture for the new lecture group ${lectureGroup}`);
    }
    prepared.push({ o, added });
  }
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

  // 4. No room / instructor clash: with the term, and between the new meetings themselves (409)
  const allNew = prepared.flatMap((x) => x.added);
  await assertNoTermClashes(allNew, term._id);
  const clashes = [];
  allNew.forEach((a, i) => {
    for (const b of allNew.slice(i + 1)) {
      if (a.day !== b.day || a.startTime !== b.startTime) continue;
      if (a.room?.toUpperCase() === b.room?.toUpperCase()) clashes.push(`${a.course.code} ${a.type} and ${b.course.code} ${b.type} are both in room ${a.room} then`);
      if (String(a.instructor) === String(b.instructor)) clashes.push(`${a.course.code} ${a.type} and ${b.course.code} ${b.type} have the same instructor then`);
      clashes.push(`${a.course.code} ${a.type} and ${b.course.code} ${b.type} are both group ${data.groupNumber}'s students at the same time`);
    }
  });
  if (clashes.length) throw new ConflictError(`The new group's meetings clash: ${clashes.length} problem(s)`, clashes);

  // 5. Save every course's new meetings together: all or nothing
  await mongoose.connection.transaction(async (session) => {
    for (const { o, added } of prepared) {
      await Slot.insertMany(
        added.map(({ course: _code, ...sl }) => ({ ...sl, offering: o.offering._id, term: term._id, course: o.offering.course._id })),
        { session }
      );
    }
  });
  return {
    message:
      `Group ${data.groupNumber}${newLecture ? ` and lecture group ${data.newLectureGroup}` : ''} added to ` +
      `${prepared.length} course${prepared.length === 1 ? '' : 's'} of ${data.major} ${data.semester}`,
    groupNumber: Number(data.groupNumber),
    lectureGroup: newLecture ? Number(data.newLectureGroup) : null,
    offerings: prepared.map(({ o, added }) => ({ offeringId: o.offering._id, code: o.offering.course.code, slots: added.length })),
  };
}

// POST /remove-group: one tutorial group of a major taken out of every course of the semester at once
// (refused if any of its seats is taken or a group timetable uses it), all together or none
export async function removeGroupFromSemester({ termId, major, semester, groupNumber }) {
  const term = await getTermById(termId);
  const list = await semesterOfferings({ termId: term._id, major, semester });
  const targets = list
    .map((o) => ({ o, slots: o.slots.filter((sl) => sl.type !== 'Lecture' && sl.groupNumber === Number(groupNumber) && sectionMajor(sl, majorsOf(o.offering.eligibleGroups)) === major) }))
    .filter((x) => x.slots.length);
  if (!targets.length) throw new NotFoundError(`No course of ${major} ${semester} has group ${groupNumber}`);
  const all = await Slot.find({ _id: { $in: targets.flatMap((x) => x.slots.map((sl) => sl._id)) } }).populate('course', 'code');
  await assertSlotsNotInUse(all);
  await mongoose.connection.transaction(async (session) => {
    await Slot.deleteMany({ _id: { $in: all.map((sl) => sl._id) } }, { session });
    await removeSlotsFromSchedules(all.map((sl) => sl._id), { session });
  });
  return {
    message: `Group ${groupNumber} removed from ${targets.length} course${targets.length === 1 ? '' : 's'} of ${major} ${semester}`,
    offerings: targets.map((x) => x.o.offering.course.code),
  };
}

// --- Req 22: the term's slots, for planning a new offering's slots against them ---
// Every slot of the term with its course, time, room and instructor (read-only; 404 for an unknown term)
export async function listTermSlots(termId) {
  const term = await getTermById(termId);
  const slots = await Slot.find({ term: term._id })
    .populate('course', 'code')
    .populate('instructor', 'name')
    .select('course type groupNumber lectureGroup major day startTime endTime room instructor')
    .lean();
  return slots.map((slot) => ({
    slotId: slot._id,
    courseCode: slot.course?.code ?? '',
    type: slot.type,
    groupNumber: slot.groupNumber,
    day: slot.day,
    startTime: slot.startTime,
    endTime: slot.endTime,
    room: slot.room,
    instructorId: slot.instructor?._id ?? null,
    instructorName: slot.instructor?.name ?? null,
  }));
}

// --- Req 26: delete an offering or one of its slots ---

// Throws 409 if any of the slots is in use, i.e. has students (the requirement) or is planned
// into a group timetable. slots are Slot documents with course populated (for messages).
async function assertSlotsNotInUse(slots) {
  // 1. Students counted in the slot's seats
  const withStudents = slots.filter((slot) => slot.assignedCount > 0);
  if (withStudents.length) {
    // a short summary, and every slot with its students as details (the screen lists them on request)
    const seats = withStudents.reduce((n, slot) => n + slot.assignedCount, 0);
    const what = withStudents.length === 1 ? `${describeSlot(withStudents[0])}: its seats` : `${withStudents.length} slots`;
    throw new ConflictError(
      `Cannot delete: ${what} still have assigned students (${seats} seat${seats === 1 ? '' : 's'} taken). Reassign or remove them first`,
      withStudents.map((slot) => `${describeSlot(slot)}: ${slot.assignedCount} student${slot.assignedCount === 1 ? '' : 's'}`)
    );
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

  // 3. The offering must still make sense without it (409). A core course doesn't lose a tutorial group
  //    on its own: removing a group's last meeting is done for the whole semester (POST /remove-group)
  const problems = checkSlotRemoval(offering.course, slot, remaining);
  if (slot.type !== 'Lecture' && !isFlexibleCourse(offering.course) && !remaining.some((sl) => sl.type !== 'Lecture' && sl.groupNumber === slot.groupNumber)) {
    problems.push(
      removeSemesterGroupMessage({
        courseCode: offering.course.code,
        major: sectionMajor(slot, majorsOf(offering.eligibleGroups)),
        semester: offering.eligibleGroups[0]?.semester,
        groupNumber: slot.groupNumber,
      })
    );
  }
  const warnings = [];
  if (problems.length) throw new ConflictError(problems.join(', '), problems);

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

// --- Adjusting an offering to its course's hours ---
// When a course's hours change, its offerings may need more or fewer weekly meetings. The admin
// chooses in the frontend: remove meetings manually (delete a slot) or automatically
// (reduce-meetings), and add meetings by picking one of the safe times (slot-options -> add a slot).

// An offering with its course (incl. hours), term and slots as plain objects (404 if missing)
// hours (optional): proposed { lectureHours, tutorialHours, labHours } to use in place of the course's
// stored ones. A course's hours may only change once its offerings match the new hours, so the
// offerings are adjusted against the proposed hours first (see courses.service updateCourse).
async function loadOfferingForChanges(offeringId, hours) {
  const offering = await CourseOffering.findById(offeringId)
    .populate('course', 'code name courseType lectureHours tutorialHours labHours')
    .populate('term', 'academicYear season');
  if (!offering) throw new NotFoundError('Course offering not found');
  const slots = (await Slot.find({ offering: offeringId }).populate('course', 'code')).map((s) => s.toObject());
  const instructorIds = (await OfferingInstructor.find({ offering: offeringId }).distinct('instructor')).map(String);
  const course = hours ? { ...offering.course.toObject(), ...hours } : offering.course;
  return { offering, course, slots, instructorIds };
}

// The proposed hours in a request's query (?lectureHours=&tutorialHours=&labHours=), or undefined
// when none is given. Query values arrive as text, so they are converted here.
export function proposedHours(query = {}) {
  const hours = {};
  for (const key of ['lectureHours', 'tutorialHours', 'labHours']) {
    if (query[key] !== undefined && query[key] !== '') hours[key] = Number(query[key]);
  }
  return Object.keys(hours).length ? hours : undefined;
}

// A slot of the offering that Team 4's group timetables would show next to a new meeting of this
// group: another meeting of the same group, or (for a new type) the same group number's other type
function timetableReference(slots, { type, groupNumber }) {
  const sameGroup = (s) => s.groupNumber === groupNumber && (type === 'Lecture') === (s.type === 'Lecture');
  return slots.find((s) => s.type === type && sameGroup(s)) ?? slots.find(sameGroup) ?? null;
}

// GET /:id/missing-groups: the tutorial and lab sections this offering has that the other offerings
// of the same study group(s) in the term still lack. Offerings are free to differ; this only lists
// where, so the administrator can add the same group to every course (POST /:otherId/slots).
export async function getMissingGroups(offeringId) {
  const { offering, course, slots } = await loadOfferingForChanges(offeringId);
  const others = await CourseOffering.find({
    term: offering.term._id,
    _id: { $ne: offering._id },
    groupKeys: { $in: offering.groupKeys },
  }).populate('course', 'code name courseType lectureHours tutorialHours labHours');
  const otherSlots = await Slot.find({ offering: { $in: others.map((o) => o._id) } }).select('offering type groupNumber').lean();
  const myMajors = majorsOf(offering.eligibleGroups);
  const semester = offering.eligibleGroups[0]?.semester;

  // Groups are per major: another course only needs this course's groups of the majors it is for
  // (a CSEN-only course never gets DMET's groups); electives and humanities may differ
  const offerings = others
    .filter((other) => !isFlexibleCourse(other.course))
    .map((other) => {
      const theirMajors = majorsOf(other.eligibleGroups.filter((g) => g.semester === semester));
      const mine = slots.filter((sl) => sl.type === 'Lecture' || theirMajors.includes(sectionMajor(sl, myMajors)));
      return {
        offeringId: other._id,
        course: { code: other.course.code, name: other.course.name },
        missing: findMissingGroups(mine, other.course, otherSlots.filter((sl) => String(sl.offering) === String(other._id))),
      };
    })
    .filter((other) => other.missing.length)
    .sort((a, b) => a.course.code.localeCompare(b.course.code));
  return { offeringId: offering._id, course: { code: course.code, name: course.name }, offerings };
}

// GET /:id/changes-needed: what each group needs to match the course's hours
export async function getChangesNeeded(offeringId, hours) {
  const { offering, course, slots } = await loadOfferingForChanges(offeringId, hours);
  const changes = findMeetingChanges(course, slots);
  const notes = [];
  const hasGroups = slots.some((s) => s.type !== 'Lecture');
  for (const type of ['Tutorial', 'Lab']) {
    const hours = course[`${type.toLowerCase()}Hours`];
    if (hours > 0 && !hasGroups) {
      notes.push(
        `${course.code} has ${type.toLowerCase()} hours but the offering has no tutorial or lab groups yet: add ${type} ` +
          "groups with the study group's group numbers (see slot-options)"
      );
    }
  }
  return {
    offeringId: offering._id,
    course: { code: course.code, name: course.name },
    term: offering.term,
    hours: { lecture: course.lectureHours, tutorial: course.tutorialHours, lab: course.labHours },
    changes,
    notes,
  };
}

// POST /:id/reduce-meetings: the automatic option for "fewer meetings". In each group of the type
// (or only groupNumber) that meets more often than the hours call for, the earliest meetings of the
// week are kept and the latest removed, also from schedules and group timetables (students keep
// the group's remaining meetings).
export async function reduceMeetings(offeringId, { type, groupNumber }, hours) {
  const { course, slots } = await loadOfferingForChanges(offeringId, hours);
  const picked = pickMeetingsToRemove(course, slots, type, groupNumber);
  if (!picked.length) {
    const which = groupNumber ? `${type} ${groupNumber}` : `${type} group`;
    throw new AppError(400, `No ${which} of ${course.code} meets more often than its ${type.toLowerCase()} hours call for`);
  }

  const ids = picked.map((s) => s._id);
  let removedFrom;
  await mongoose.connection.transaction(async (session) => {
    await Slot.deleteMany({ _id: { $in: ids } }, { session });
    removedFrom = await removeSlotsFromSchedules(ids, { session });
  });

  const remaining = slots.filter((s) => !ids.some((id) => String(id) === String(s._id)));
  return {
    message: `Removed ${picked.length} extra ${type.toLowerCase()} meeting(s) from ${course.code}; each group keeps its earliest meeting(s) of the week`,
    removed: picked.map(describeSlot),
    removedFrom,
    warnings: checkMeetingCounts(course, remaining),
  };
}

// The new meeting the admin is choosing a time for (without a time yet)
function newMeetingDraft({ course, slots, type, groupNumber, lectureGroup, room, instructorId }) {
  // An existing tutorial/lab group keeps its lecture group; a new one needs it given
  const known = slots.find((s) => s.type !== 'Lecture' && s.groupNumber === groupNumber)?.lectureGroup;
  const lg = type === 'Lecture' ? undefined : lectureGroup ?? known;
  if (type !== 'Lecture' && lg == null) {
    throw new AppError(400, `lectureGroup is required for a new ${type} group ${groupNumber} (the lecture group it belongs to)`);
  }
  return {
    type,
    groupNumber,
    ...(lg != null ? { lectureGroup: lg } : {}),
    room: room ?? null,
    instructor: instructorId ?? null,
    course: { code: course.code },
  };
}

// Throws 400 if the course has no hours for this type (an offering of it can't have such slots)
function assertCourseHasType(course, type) {
  if (!course[`${type.toLowerCase()}Hours`]) {
    throw new AppError(400, `${course.code} has no ${type.toLowerCase()} hours, so it cannot have ${type} slots`);
  }
}

// GET /:id/slot-options: every GUC time where a new meeting of this group could go without breaking
// any create rule: the group's own meetings, its lecture group's lectures, group timetables using
// the group (Team 4), and the room / instructor if given.
export async function getSlotOptions(offeringId, rawQuery) {
  // Query values arrive as text ("1"); validation checked they're numbers, but Express 5 doesn't keep
  // its converted copy on req.query, so convert the number fields here
  const query = {
    ...rawQuery,
    groupNumber: Number(rawQuery.groupNumber),
    ...(rawQuery.lectureGroup != null ? { lectureGroup: Number(rawQuery.lectureGroup) } : {}),
  };
  const { offering, course, slots, instructorIds } = await loadOfferingForChanges(offeringId, proposedHours(rawQuery));
  assertCourseHasType(course, query.type);

  // A core course can't start a tutorial or lecture group its semester doesn't have (adding the slot
  // would be refused with 400): say so now, and which page adds it, and offer no times
  const problem = await semesterGroupProblem({ offering, course, slots, type: query.type, groupNumber: query.groupNumber, major: query.major });
  if (problem) {
    return {
      offeringId: offering._id,
      group: { type: query.type, groupNumber: query.groupNumber, lectureGroup: query.lectureGroup ?? null },
      checkedRoom: query.room ?? null,
      checkedInstructorId: query.instructorId ?? null,
      options: [],
      blocked: problem.message,
      // where the group is added: Offerings → Manage groups, for this major and semester
      addGroup: { major: problem.major, semester: problem.semester, newLectureGroup: problem.kind === 'lecture' },
      warnings: [],
      notes: [],
    };
  }

  const draft = newMeetingDraft({ course, slots, ...query });

  // The term's other slots, for room and instructor clashes
  const termSlots = await Slot.find({ term: offering.term._id, offering: { $ne: offering._id } }).populate('course', 'code');

  const options = [];
  for (const time of allGucTimes()) {
    const candidate = { ...draft, ...time };
    if (newSlotProblems({ course, instructorIds, slots, newSlot: candidate }).length) continue;
    if (findSlotClashes([candidate], termSlots).length) continue;
    options.push({ ...time, warnings: [] });
  }

  // Group timetables (Team 4) that already contain this group: only times free there too.
  // Asked once first; only if a timetable uses the group are the times checked (in parallel, since
  // each check runs several database queries)
  const reference = timetableReference(slots, draft);
  const usedBy = reference ? (await checkSlotMove(reference._id)).usedBy : [];
  let safe = options;
  if (usedBy.length) {
    const results = await Promise.all(
      options.map((o) => checkSlotMove(reference._id, { day: o.day, startTime: o.startTime, endTime: o.endTime }))
    );
    safe = options.filter((_, i) => results[i].clashFree);
  }

  return {
    offeringId: offering._id,
    group: { type: draft.type, groupNumber: draft.groupNumber, lectureGroup: draft.lectureGroup ?? null },
    checkedRoom: query.room ?? null,
    checkedInstructorId: query.instructorId ?? null,
    options: safe,
    warnings: [],
    notes: usedBy.length
      ? [`Also checked against the timetable(s) of ${usedBy.join(', ')}`]
      : ['No group timetable uses this group yet, so only the offering, the room and the instructor were checked'],
  };
}

// POST /:id/slots: add one weekly meeting (e.g. picked from slot-options). Every create rule is
// checked again for this meeting, in case something changed since the options were listed.
export async function addSlot(offeringId, data, hours) {
  const { offering, course, slots, instructorIds } = await loadOfferingForChanges(offeringId, hours);
  assertCourseHasType(course, data.type);
  const { instructorId, ...fields } = data;
  // Which major the section is for: another meeting of the same group decides it; otherwise the
  // request does, or the offering's only major
  const sameGroup = slots.find((s) => s.type === fields.type && s.groupNumber === fields.groupNumber && s.major);
  const majors = assignSlotMajors(
    [{ ...fields, instructor: instructorId, major: fields.major ?? sameGroup?.major, course: { code: course.code } }],
    offering.eligibleGroups
  );
  const { course: _named, ...newSlot } = majors.slots[0];
  if (newSlot.major === undefined) delete newSlot.major;
  if (sameGroup && newSlot.major && newSlot.major !== sameGroup.major) {
    majors.problems.push(`${fields.type} ${fields.groupNumber} is a ${sameGroup.major} section: all its meetings are for one major`);
  }

  // 1. A core course doesn't get a new tutorial or lecture group on its own: every core course of the
  //    major has the same groups, so a group is added to all of them at once (POST /add-group). Checked
  //    first, as the other rules would only describe the missing group's symptoms.
  const groupProblem = await semesterGroupProblem({
    offering, course, slots, type: newSlot.type, groupNumber: newSlot.groupNumber, major: newSlot.major,
  });
  if (groupProblem) throw new AppError(400, groupProblem.message, [groupProblem.message]);

  // 2. The offering with the new meeting still passes the create rules (400)
  const problems = [
    ...newSlotProblems({ course, instructorIds, slots, newSlot: { ...newSlot, course: { code: course.code } } }),
    ...majors.problems,
  ];
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

  // 2. Room / instructor free in the term (409)
  await assertNoTermClashes([newSlot], offering.term._id, slots.map((s) => s._id));

  const warnings = [];

  // 3. Group timetables (Team 4) that already contain this group (409)
  const reference = timetableReference(slots, newSlot);
  if (reference) {
    const move = await checkSlotMove(reference._id, { day: newSlot.day, startTime: newSlot.startTime, endTime: newSlot.endTime });
    if (!move.clashFree) {
      throw new ConflictError(
        `${describeSlot({ ...newSlot, course: { code: course.code } })} would clash in the timetable of ` +
          `${move.clashes.map((c) => c.group).join(', ')}`
      );
    }
  }

  // 4. Save
  await Slot.create({ ...newSlot, offering: offering._id, term: offering.term._id, course: course._id });
  warnings.push(...checkMeetingCounts(course, [...slots, newSlot]));
  return { offering: await getOfferingDetails(offering._id), warnings };
}

// --- Req 25: update an offering or one of its slots ---
// "Updating a slot must not create a timetable conflict or reduce capacity below its assigned-student count."
// The changed slot / offering must pass the same rules as create; students and group timetables
// that use a slot follow its new day, time or room automatically (they point to the slot).

// PATCH /:id/slots/:slotId: change a slot's day / time, room, instructor, capacity or lecture group
export async function updateSlot(offeringId, slotId, changes) {
  const { offering, course, slots, instructorIds } = await loadOfferingForChanges(offeringId);
  const current = slots.find((s) => String(s._id) === String(slotId));
  if (!current) throw new NotFoundError('Slot not found in this offering');
  if (current.type === 'Lecture' && changes.lectureGroup != null) {
    throw new AppError(400, 'lectureGroup is only for tutorials and labs');
  }

  const { instructorId, ...fields } = changes;
  const updated = { ...current, ...fields };
  if (instructorId !== undefined) updated.instructor = instructorId; // null removes the instructor
  const others = slots.filter((s) => s !== current);
  const named = (slot) => ({ ...slot, course: { code: course.code } });

  // The major a section is for: tutorials and labs only, and one of the offering's majors (400)
  if (changes.major !== undefined) {
    const majors = [...new Set(offering.eligibleGroups.map((group) => group.major))];
    if (current.type === 'Lecture') throw new AppError(400, 'A lecture is shared by the majors and has no major of its own');
    if (!majors.includes(changes.major)) {
      throw new AppError(400, `${changes.major} is not one of the offering's majors (${majors.join(', ')})`);
    }
  }

  // 1. Capacity can't drop below the students already assigned (the requirement) (400)
  if (updated.maxCapacity < current.assignedCount) {
    throw new AppError(
      400,
      `${describeSlot(named(current))}: maxCapacity can't be lower than the ${current.assignedCount} student(s) assigned`
    );
  }

  // 2. The offering with the changed slot still passes the create rules (400)
  const problems = newSlotProblems({ course, instructorIds, slots: others, newSlot: named(updated) });
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

  // 3. Room / instructor free in the term (409)
  await assertNoTermClashes([updated], offering.term._id, slots.map((s) => s._id));

  const warnings = [];

  // 4. Group timetables that use the slot (Team 4): the new time must not clash there (the requirement's
  //    "timetable conflict"), and its lecture group can't change under them (409)
  const timeChanged = ['day', 'startTime', 'endTime'].some((key) => updated[key] !== current[key]);
  const newTime = { day: updated.day, startTime: updated.startTime, endTime: updated.endTime };
  const move = await checkSlotMove(slotId, timeChanged ? newTime : undefined);
  if (timeChanged && !move.clashFree) {
    throw new ConflictError(
      `${describeSlot(named(updated))} would clash in the timetable of ${move.clashes.map((c) => c.group).join(', ')}`
    );
  }
  if (updated.major !== current.major && move.usedBy.length) {
    throw new ConflictError(
      `${describeSlot(named(current))}: its major can't change while it is in the timetable of ` +
        `${move.usedBy.join(', ')}. Remove it from the group first`
    );
  }
  if (updated.lectureGroup !== current.lectureGroup && move.usedBy.length) {
    throw new ConflictError(
      `${describeSlot(named(current))}: its lecture group can't change while it is in the timetable of ` +
        `${move.usedBy.join(', ')}. Remove it from the group first`
    );
  }

  // 5. Save, only if capacity is still enough (a student could have been assigned meanwhile) (409)
  const set = {};
  const unset = {};
  for (const key of ['day', 'startTime', 'endTime', 'room', 'maxCapacity', 'lectureGroup', 'major']) {
    if (fields[key] !== undefined) set[key] = fields[key];
  }
  if (instructorId === null) unset.instructor = '';
  else if (instructorId !== undefined) set.instructor = instructorId;
  const { matchedCount } = await Slot.updateOne(
    { _id: slotId, assignedCount: { $lte: updated.maxCapacity } },
    { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }
  );
  if (!matchedCount) {
    throw new ConflictError(`${describeSlot(named(current))}: students were assigned meanwhile; maxCapacity is now too low`);
  }
  // Every weekly meeting of the group is for the same major
  if (fields.major !== undefined) {
    await Slot.updateMany({ offering: offering._id, type: current.type, groupNumber: current.groupNumber }, { $set: { major: fields.major } });
  }

  // Allowed but worth knowing: assigned students' schedules follow the change
  const roomChanged = updated.room !== current.room;
  if (current.assignedCount > 0 && (timeChanged || roomChanged)) {
    warnings.push(
      `${current.assignedCount} student(s) assigned to ${describeSlot(named(current))} now have it as ` +
        `${describeSlot(named(updated))}`
    );
  }
  return { offering: await getOfferingDetails(offering._id), warnings };
}

// Whether any of the slots is used by an active student schedule or a group timetable (Team 4)
async function findSlotUsage(slots) {
  const schedules = await findSchedulesUsingSlots(slots.map((slot) => slot._id));
  const timetables = new Set();
  for (const slot of slots) (await checkSlotMove(slot._id)).usedBy.forEach((label) => timetables.add(label));
  return { activeSchedules: schedules.filter(blocksUnpublish).length, timetables: [...timetables] };
}

// PATCH /:id: change the offering's instructors and/or eligible groups
export async function updateOffering(offeringId, changes) {
  const { offering, course, slots } = await loadOfferingForChanges(offeringId);
  const warnings = [];

  // Instructors: they must exist, and anyone still teaching one of its slots must stay (400)
  if (changes.instructorIds) {
    const found = await Instructor.find({ _id: { $in: changes.instructorIds } }).select('_id');
    const missing = findMissingIds(changes.instructorIds, found.map((i) => i._id));
    if (missing.length) throw new AppError(400, `Unknown instructor(s): ${missing.join(', ')}`);
    const keep = changes.instructorIds.map(String);
    const stillTeaching = slots.filter((s) => s.instructor && !keep.includes(String(s.instructor)));
    if (stillTeaching.length) {
      const names = await Instructor.find({ _id: { $in: stillTeaching.map((s) => s.instructor) } }).select('name');
      throw new AppError(
        400,
        `${names.map((i) => i.name).join(', ')} still teach(es) ${stillTeaching.map(describeSlot).join(', ')}: ` +
          'change those slots first'
      );
    }
  }

  // Eligible groups: one semester, no other offering of the course for those study groups, and no
  // study group removed (or semester changed) while students or group timetables use the offering
  let groupKeys;
  if (changes.eligibleGroups) {
    const problems = [...checkEligibleGroups(changes.eligibleGroups), ...checkGroupsMatchCourse(course, changes.eligibleGroups)];
    if (problems.length) throw new AppError(400, problems.join(', '), problems);

    groupKeys = changes.eligibleGroups.map(groupKey);
    const duplicate = await CourseOffering.findOne({
      course: course._id,
      term: offering.term._id,
      _id: { $ne: offering._id },
      groupKeys: { $in: groupKeys },
    });
    if (duplicate) {
      const shared = sharedEligibleGroups(changes.eligibleGroups, duplicate.eligibleGroups);
      throw new ConflictError(`${course.code} already has an offering for ${shared.join(', ')} in ${offering.term.name ?? 'this term'}`);
    }

    const keptMajors = new Set(changes.eligibleGroups.map((g) => g.major));
    const orphaned = slots.filter((s) => s.major && !keptMajors.has(s.major));
    if (orphaned.length) {
      const lost = [...new Set(orphaned.map((s) => s.major))];
      throw new AppError(
        400,
        `${orphaned.length} tutorial or lab slot(s) are for ${lost.join(', ')}: give them to another major or delete them before removing ${lost.join(', ')}`
      );
    }
    const removed = offering.eligibleGroups.filter((g) => !groupKeys.includes(groupKey(g)));
    if (removed.length && slots.length) {
      const usage = await findSlotUsage(slots);
      if (usage.activeSchedules || usage.timetables.length) {
        const users = [
          ...(usage.activeSchedules ? [`${usage.activeSchedules} student schedule(s)`] : []),
          ...(usage.timetables.length ? [`the timetable(s) of ${usage.timetables.join(', ')}`] : []),
        ];
        throw new ConflictError(
          `Cannot remove ${removed.map((g) => `${g.major} semester ${g.semester}`).join(', ')}: ` +
            `${users.join(' and ')} use this offering. Remove them first`
        );
      }
    }
  }

  // Save both together
  await mongoose.connection.transaction(async (session) => {
    if (changes.eligibleGroups) {
      await CourseOffering.updateOne(
        { _id: offering._id },
        { $set: { eligibleGroups: changes.eligibleGroups, groupKeys } },
        { session }
      );
    }
    if (changes.instructorIds) {
      await OfferingInstructor.deleteMany({ offering: offering._id }, { session });
      await OfferingInstructor.insertMany(
        changes.instructorIds.map((instructor) => ({ offering: offering._id, instructor })),
        { session }
      );
    }
  });

  return { offering: await getOfferingDetails(offering._id), warnings };
}

// --- Req 24: duplicate the offerings of a previous term into a target term ---
// Every copy is an unpublished draft that the administrator reviews and publishes. Only the plan is
// copied: course, eligible groups, instructors, and each slot's group, day, time, room, instructor and
// maximum capacity. Students, assigned counts, schedules, requests, status and history are not.
// Offerings that already exist in the target (same course and study group) are skipped, never
// overwritten; room or instructor conflicts are flagged for the administrator to fix.
// dryRun: only say what would happen, without saving.
export async function duplicateOfferings({ sourceAcademicYear, sourceSeason, targetTermId, dryRun = false }, createdBy) {
  // 1. Both terms exist (404), and the source is a previous term (400)
  const target = await getTermById(targetTermId);
  const source = (await listTerms()).find((t) => t.academicYear === sourceAcademicYear && t.season === sourceSeason);
  if (!source) throw new NotFoundError(`Academic term ${sourceSeason} ${sourceAcademicYear} not found`);
  const termProblems = checkDuplicateTerms(source, target);
  if (termProblems.length) throw new AppError(400, termProblems.join(', '));

  // 2. The source offerings (404 if none), and which to copy or skip
  const sourceOfferings = await CourseOffering.find({ term: source._id })
    .populate('course', 'code name courseType lectureHours tutorialHours labHours offeringSeasons deletedAt')
    .lean();
  if (!sourceOfferings.length) throw new NotFoundError(`${source.name} has no course offerings to copy`);
  const targetOfferings = await CourseOffering.find({ term: target._id }).select('course eligibleGroups').lean();
  const { toCopy, skipped } = planOfferingCopies(sourceOfferings, targetOfferings, target.name);

  // 3. The instructors and slots of the offerings being copied (one query each, not one per offering)
  const sourceIds = toCopy.map((offering) => offering._id);
  const links = await OfferingInstructor.find({ offering: { $in: sourceIds } }).lean();
  const sourceSlots = await Slot.find({ offering: { $in: sourceIds } }).sort({ type: 1, groupNumber: 1 }).lean();
  const copies = toCopy.map((offering) => {
    const mine = (doc) => String(doc.offering) === String(offering._id);
    return {
      offering,
      instructorIds: links.filter(mine).map((link) => link.instructor),
      // course code only for the messages; the real course id is set when saving
      slots: sourceSlots.filter(mine).map((slot) => ({ ...copySlotFields(slot), course: { code: offering.course.code } })),
    };
  });

  // 4. Flag (not block) room or instructor conflicts with the target term's slots and between the copies
  const termSlots = await Slot.find({ term: target._id }).populate('course', 'code').lean();
  const conflicts = findCopyConflicts(copies, termSlots);

  // 5. Save every copy together: if any write fails, none are kept
  const newIds = [];
  if (!dryRun && copies.length) {
    await mongoose.connection.transaction(async (session) => {
      newIds.length = 0; // a retried transaction starts again
      for (const copy of copies) {
        const { course, eligibleGroups } = copy.offering;
        // status is left to its default (draft); publishedAt / publishedBy are not set
        const [offering] = await CourseOffering.create(
          [{ course: course._id, term: target._id, eligibleGroups, groupKeys: eligibleGroups.map(groupKey), createdBy }],
          { session }
        );
        newIds.push(offering._id);
        if (copy.instructorIds.length) {
          await OfferingInstructor.insertMany(
            copy.instructorIds.map((instructor) => ({ offering: offering._id, instructor })),
            { session }
          );
        }
        if (copy.slots.length) {
          // assignedCount is left to its default (0): no students are copied
          await Slot.insertMany(
            copy.slots.map(({ course: _code, ...slot }) => ({ ...slot, offering: offering._id, term: target._id, course: course._id })),
            { session }
          );
        }
      }
    });
  }

  // 6. What was (or would be) copied, with remaining capacity recalculated from the copied maximum
  const copied = copies.map((copy, i) => {
    const { course, eligibleGroups } = copy.offering;
    return {
      ...(dryRun ? {} : { offeringId: newIds[i] }),
      course: { code: course.code, name: course.name },
      eligibleGroups: eligibleGroups.map(({ major, semester }) => ({ major, semester })),
      instructorCount: copy.instructorIds.length,
      slots: copy.slots.map(({ course: _code, ...slot }) => ({ ...slot, remainingCapacity: calcRemainingCapacity(slot) })),
      conflicts: conflicts[i],
      warnings: [
        ...(isOfferedInSeason(course, target.season)
          ? []
          : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${target.season}`]),
        ...checkMeetingCounts(course, copy.slots),
      ],
    };
  });

  const flagged = copied.filter((c) => c.conflicts.length).length;
  return {
    message:
      `${copied.length} offering(s) ${dryRun ? 'would be' : 'were'} copied from ${source.name} ` +
      `into ${target.name} as unpublished drafts, ${skipped.length} skipped` +
      (flagged ? `, ${flagged} with room or instructor conflicts to fix` : '') +
      '. Review and publish them before scheduling uses them',
    dryRun,
    sourceTerm: { _id: source._id, name: source.name },
    targetTerm: { _id: target._id, name: target.name },
    copied,
    skipped,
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

// --- One course for several semesters at once (DMET 502 for DMET semester 5 and CSEN semester 7) ---

// Creates one offering per part (semester), all with the same course, term and instructors, in one
// transaction: either every offering is saved or none is. Each part gets the same checks as create
// offering; the parts' slots also can't clash with each other.
// Returns { offerings, warnings }.
export async function createMultiSemesterOfferings(data, createdBy) {
  // 1. The course and the term must exist (404)
  const course = await getCourseByCode(data.courseCode);
  const term = await getTermById(data.termId);

  // 2. University rules, per part and between the parts (400)
  const problems = [...checkSemesterParts(data.parts), ...checkGroupsMatchCourse(course, data.parts.flatMap((part) => part.eligibleGroups))];
  const parts = data.parts.map((part) => {
    const label = describePart(part.eligibleGroups);
    const withMajors = assignSlotMajors(
      part.slots.map(({ instructorId, ...slot }) => ({ ...slot, instructor: instructorId })),
      part.eligibleGroups
    );
    problems.push(
      ...[...withMajors.problems, ...checkNewOffering({ course, instructorIds: data.instructorIds, slots: withMajors.slots })].map(
        (problem) => `${label}: ${problem}`
      )
    );
    return { eligibleGroups: part.eligibleGroups, slots: withMajors.slots, groupKeys: part.eligibleGroups.map(groupKey), label };
  });
  problems.push(...findPartClashes(parts));
  if (problems.length) throw new AppError(400, problems.join(', '), problems);

  // 3. One offering per course, per term, per study group (409)
  const allKeys = parts.flatMap((part) => part.groupKeys);
  const duplicate = await CourseOffering.findOne({ course: course._id, term: term._id, groupKeys: { $in: allKeys } });
  if (duplicate) {
    const all = parts.flatMap((part) => part.eligibleGroups);
    const shared = sharedEligibleGroups(all, duplicate.eligibleGroups);
    throw new ConflictError(`${course.code} already has an offering for ${shared.join(', ')} in ${term.name}`);
  }

  // 4. Every instructor must exist (400)
  const instructors = await Instructor.find({ _id: { $in: data.instructorIds } }).select('_id');
  const missing = findMissingIds(data.instructorIds, instructors.map((i) => i._id));
  if (missing.length) throw new AppError(400, `Unknown instructor(s): ${missing.join(', ')}`);

  // 5. No room or instructor clash with slots already in this term (409)
  await assertNoTermClashes(parts.flatMap((part) => part.slots), term._id);

  // 5b. Each part has the same groups as its study group's other core offerings (400; electives warn)
  const structureWarnings = [];
  for (const part of parts) {
    const found = await checkGroupStructure({ course, slots: part.slots, termId: term._id, eligibleGroups: part.eligibleGroups, label: part.label });
    structureWarnings.push(...found);
  }

  // 6. Save every offering with its instructor links and slots together
  const offeringIds = [];
  await mongoose.connection.transaction(async (session) => {
    offeringIds.length = 0; // a retried transaction starts over
    for (const part of parts) {
      const [offering] = await CourseOffering.create(
        [{ course: course._id, term: term._id, eligibleGroups: part.eligibleGroups, groupKeys: part.groupKeys, createdBy }],
        { session }
      );
      offeringIds.push(offering._id);
      await OfferingInstructor.insertMany(
        data.instructorIds.map((instructor) => ({ offering: offering._id, instructor })),
        { session }
      );
      await Slot.insertMany(
        part.slots.map((slot) => ({ ...slot, offering: offering._id, term: term._id, course: course._id })),
        { session }
      );
    }
  });

  // 7. Warnings, as in create offering (season once, meeting counts per part)
  const warnings = [
    ...(isOfferedInSeason(course, term.season)
      ? []
      : [`${course.code} is normally offered in ${course.offeringSeasons.join(', ')}, not ${term.season}`]),
    ...parts.flatMap((part) => checkMeetingCounts(course, part.slots).map((warning) => `${part.label}: ${warning}`)),
    ...structureWarnings,
  ];

  const offerings = [];
  for (const id of offeringIds) offerings.push(await getOfferingDetails(id));
  return { offerings, warnings };
}
