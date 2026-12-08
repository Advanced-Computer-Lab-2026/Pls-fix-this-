// Service: all business logic; the only file that uses the model
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import mongoose from 'mongoose';
import Course from './courses.model.js';
import {
  checkNewCourse,
  findMissingCodes,
  calcCreditHours,
  findPrerequisiteCycle,
  termTiming,
  checkImportHeader,
  readImportRow,
  findRepeatedCodes,
  isCurriculumSheet,
  readCurriculumSheet,
} from './courses.rules.js';
// Req 128: each CSV row is checked exactly like a create body
import { checkCourseRow } from './courses.validation.js';
import { parseCsv } from '../../core/utils/parseCsv.js';
// Other modules are used only through their services (guide convention 2).
// courseOfferings.service also imports this file; that's fine because both only call
// each other inside functions, never at the top of the file.
import {
  findOfferings,
  findSlots,
  deleteOffering,
  getChangesNeeded,
} from '../courseOfferings/courseOfferings.service.js';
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

// Req 20: changes is the validated body: only the fields the administrator wants to change
export async function updateCourse(id, changes) {
  // A deleted course can't be edited; creating it again brings it back (404)
  const course = await Course.findOne({ _id: id, ...ACTIVE }).populate('prerequisites', 'code');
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

  // 2. A new code must not belong to another course, deleted ones included
  //    (a deleted course keeps its code so it can be brought back)
  if (changes.code && changes.code !== course.code) {
    const owner = await Course.findOne({ code: changes.code }).select('deletedAt');
    if (owner?.deletedAt) {
      throw new AppError(409, `Course ${changes.code} belongs to a deleted course; create it again to bring it back`);
    }
    if (owner) throw new AppError(409, `Course ${changes.code} already exists`);
  }

  // 3. New prerequisites must exist (and not be deleted) and must not create a loop; convert codes to ids
  const update = { ...changes, creditHours: calcCreditHours(merged) };
  if (changes.prerequisites) {
    const prereqs = await Course.find({ code: { $in: changes.prerequisites }, ...ACTIVE }).select('_id code');
    const missing = findMissingCodes(changes.prerequisites, prereqs.map((p) => p.code));
    if (missing.length) throw new AppError(400, `Unknown prerequisite(s): ${missing.join(', ')}`);

    await assertNoPrerequisiteLoop(course._id, prereqs.map((p) => p._id), merged.code);
    update.prerequisites = prereqs.map((p) => p._id);
  }

  // 4. New hours: the course's ongoing and upcoming offerings must already have the weekly meetings
  //    the new hours call for (409). They are adjusted first, against the proposed hours (the
  //    offerings module's changes-needed / reduce-meetings / add slot with ?lectureHours=...), and
  //    then the course is saved; or the administrator gives the update up. Nothing is saved here.
  const hoursChanged = HOUR_FIELDS.some((field) => field in changes && changes[field] !== course[field]);
  if (hoursChanged) {
    const waiting = (await findOfferingsToAdjust(course._id, hoursOf(merged))).filter((o) => o.changesNeeded.length);
    if (waiting.length) {
      throw new ConflictError(
        `The new hours of ${merged.code} don't match its offering${waiting.length === 1 ? '' : 's'} in ` +
          `${waiting.map((o) => o.term).join(', ')}. Adjust ${waiting.length === 1 ? 'it' : 'them'} to the new hours first, then save again`
      );
    }
  }

  // 5. Save; creditHours is always recalculated from the hours, never taken from the client
  course.set(update);
  await course.save();
  await course.populate('prerequisites', 'code name');

  // Offerings already show the new code, name and hours on their own: they only store the course id.
  // offeringsToAdjust is kept in the answer for its notes (e.g. "has tutorial hours but no groups yet")
  const offeringsToAdjust = hoursChanged ? await findOfferingsToAdjust(course._id) : [];
  return { course, offeringsToAdjust };
}

const HOUR_FIELDS = ['lectureHours', 'tutorialHours', 'labHours'];
const hoursOf = (source) => Object.fromEntries(HOUR_FIELDS.map((field) => [field, source[field]]));

// GET /:id/offerings-to-adjust?lectureHours=&tutorialHours=&labHours= : the offerings that would not
// match these hours (the stored ones for a field left out). Asked before an update that changes hours
export async function getOfferingsToAdjust(id, proposed = {}) {
  const course = await Course.findOne({ _id: id, ...ACTIVE });
  if (!course) throw new NotFoundError('Course not found');
  const hours = { ...hoursOf(course), ...proposed };
  const offeringsToAdjust = (await findOfferingsToAdjust(course._id, hours)).filter((o) => o.changesNeeded.length);
  return { course: { _id: course._id, code: course.code, name: course.name }, hours, offeringsToAdjust };
}

// Ongoing and upcoming offerings of the course that need meetings added or removed.
// Past offerings are history and stay as they were
//
// FRONTEND (admin course page, to build later): after PATCH /api/courses/:id, if the response's
// offeringsToAdjust is not empty, open an "Adjust offerings" screen straight away. It goes through
// each entry and shows its changesNeeded (e.g. "Lecture group 1 needs 1 more meeting").
//   - timing 'upcoming': the admin must resolve it there (the screen stays until every change is done;
//     re-check with GET /api/course-offerings/:offeringId/changes-needed until changes is empty)
//   - timing 'ongoing': shown so the admin knows, but optional (students are already attending)
// Per change, the choices the offerings module already provides (its owner meant the admin to pick,
// see courseOfferings.service.js "Adjusting an offering to its course's hours"):
//   - change 'remove', automatically -> POST   /api/course-offerings/:offeringId/reduce-meetings { type, groupNumber? }
//   - change 'remove', by hand       -> DELETE /api/course-offerings/:offeringId/slots/:slotId
//   - change 'add'                   -> GET    /api/course-offerings/:offeringId/slot-options?type=&groupNumber=
//                                       (the change's type and groupNumber; pick one of the safe times)
//                                       then POST /api/course-offerings/:offeringId/slots
// The course update itself never changes offerings or slots.
// hours (optional): check against these in place of the stored hours
async function findOfferingsToAdjust(courseId, hours) {
  const offerings = await findOfferings({ courseId });
  const toAdjust = [];
  for (const offering of offerings) {
    const term = await getTermById(offering.term._id);
    const timing = termTiming(term);
    if (timing === 'past') continue;

    const { changes, notes } = await getChangesNeeded(offering._id, hours);
    if (changes.length || notes.length) {
      toAdjust.push({ offeringId: offering._id, term: term.name, timing, changesNeeded: changes, notes });
    }
  }
  return toAdjust;
}

// Loads which course needs which and asks the rules whether the new prerequisites close a loop
async function assertNoPrerequisiteLoop(courseId, prerequisiteIds, courseCode) {
  const courses = await Course.find(ACTIVE).select('code prerequisites').lean();
  const graph = new Map(courses.map((c) => [String(c._id), c.prerequisites.map(String)]));

  const loop = findPrerequisiteCycle(String(courseId), prerequisiteIds.map(String), graph);
  if (!loop) return;

  // Show codes instead of ids; this course may be getting a new code in the same update
  const codes = new Map(courses.map((c) => [String(c._id), c.code]));
  codes.set(String(courseId), courseCode);
  throw new AppError(400, `Prerequisite loop: ${loop.map((id) => codes.get(id)).join(' -> ')}`);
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

// Req 128: import courses from a CSV file's text. Every row is checked first, against the same
// rules as create; if any row has a problem nothing is saved and every problem comes back with
// its row number, so the administrator can fix the whole file at once. Otherwise, in one
// transaction, new codes are created, existing ones updated and deleted ones brought back.
// dryRun: only check, and say what would be created / updated / restored.
// Returns { valid: false, message, errors } or { valid: true, created, updated, restored, ... }
export async function importCourses(csv, { dryRun = false } = {}) {
  // 1. Read the file; the header must have the required columns and no unknown ones (400).
  //    The university's curriculum sheet is turned into the same columns first.
  const parsed = parseCsv(csv);
  const lines = [{ line: 1, cells: parsed.header }, ...parsed.rows];
  const { header, rows } = isCurriculumSheet(lines) ? readCurriculumSheet(lines) : parsed;
  const { columns, problems: headerProblems } = checkImportHeader(header);
  if (headerProblems.length) throw new AppError(400, headerProblems.join(', '));
  if (!rows.length) throw new AppError(400, 'The file has no course rows');

  // 2. Each row on its own: values (like create), credit hours, university rules
  const entries = rows.map(({ line, cells }) => {
    const read = readImportRow(columns, cells, header.length);
    const { course, problems } = checkCourseRow(read.course);
    const all = [...read.problems, ...problems];
    // creditHours against the hours: whenever the three hours themselves are usable, also when
    // the row has other problems, so every problem of a row is listed at once
    const rowHours = HOUR_FIELDS.map((field) => course?.[field] ?? 0);
    if (read.creditHours !== null && rowHours.every((value) => Number.isInteger(value) && value >= 0)) {
      const total = rowHours.reduce((sum, value) => sum + value, 0);
      if (read.creditHours !== total) {
        all.push(`creditHours ${read.creditHours} doesn't match lecture + tutorial + lab hours (${total})`);
      }
    }
    if (!problems.length) all.push(...checkNewCourse(course));
    return { row: line, code: course.code ?? read.course.code, course, problems: all };
  });

  // 3. Across rows: each code only once in the file (no duplicates)
  for (const [code, lines] of findRepeatedCodes(entries)) {
    for (const entry of entries.filter((e) => e.code === code)) {
      entry.problems.push(`${code} appears more than once in the file (rows ${lines.join(', ')})`);
    }
  }

  // 4. Prerequisites: in the file or in the catalogue, and no loops once the file is applied
  const catalogue = await Course.find(ACTIVE).select('code prerequisites').populate('prerequisites', 'code').lean();
  const fileCodes = new Set(entries.map((e) => e.code));
  const known = new Set([...fileCodes, ...catalogue.map((c) => c.code)]);
  // Which course needs which, by code, as it would be after the import
  const graph = new Map(catalogue.map((c) => [c.code, c.prerequisites.map((p) => p.code)]));
  for (const e of entries) graph.set(e.code, e.course.prerequisites ?? []);

  for (const e of entries) {
    const prerequisites = e.course.prerequisites ?? [];
    const missing = prerequisites.filter((p) => !known.has(p));
    if (missing.length) e.problems.push(`Unknown prerequisite(s): ${missing.join(', ')}`);
    const loop = findPrerequisiteCycle(e.code, prerequisites, graph);
    if (loop) e.problems.push(`Prerequisite loop: ${loop.join(' -> ')}`);
  }

  // 5. Any problem: nothing is saved (the controller answers 400 with every row's problems)
  const errors = entries.filter((e) => e.problems.length).map(({ row, code, problems }) => ({ row, code, problems }));
  if (errors.length) {
    return { valid: false, message: `${errors.length} row(s) have problems; nothing was imported`, errors };
  }

  // 6. What happens to each code: created, updated (active) or restored (deleted)
  const existing = new Map((await Course.find({ code: { $in: [...fileCodes] } })).map((c) => [c.code, c]));
  const outcome = (code) => (!existing.has(code) ? 'created' : existing.get(code).deletedAt ? 'restored' : 'updated');
  const codesBy = (kind) => entries.filter((e) => outcome(e.code) === kind).map((e) => e.code);
  // Every row as it will be saved, with what happens to it: shown as a preview before importing
  const preview = entries.map(({ row, code, course }) => ({
    row,
    action: outcome(code),
    code,
    name: course.name,
    courseType: course.courseType,
    faculty: course.faculty,
    lectureHours: course.lectureHours,
    tutorialHours: course.tutorialHours,
    labHours: course.labHours,
    creditHours: calcCreditHours(course),
    recommendedFor: course.recommendedFor,
    offeringSeasons: course.offeringSeasons,
    prerequisites: course.prerequisites ?? [],
  }));
  const summary = { created: codesBy('created'), updated: codesBy('updated'), restored: codesBy('restored'), preview };
  if (dryRun) return { valid: true, dryRun: true, ...summary };

  // 7. Save everything in one transaction: first the courses, then their prerequisites
  //    (a prerequisite may be another row of the same file, so all ids must exist first)
  let hoursChanged;
  await mongoose.connection.transaction(async (session) => {
    hoursChanged = []; // reset: the transaction may run this function again on a retry
    const ids = new Map(catalogue.map((c) => [c.code, c._id]));

    for (const { code, course } of entries) {
      const { prerequisites, ...fields } = course;
      const data = { ...fields, creditHours: calcCreditHours(fields), deletedAt: null };
      const doc = existing.get(code);
      if (doc) {
        if (!doc.deletedAt && HOUR_FIELDS.some((field) => doc[field] !== data[field])) hoursChanged.push(doc);
        doc.set(data);
        await doc.save({ session });
        ids.set(code, doc._id);
      } else {
        const [created] = await Course.create([data], { session });
        ids.set(code, created._id);
      }
    }

    for (const { code, course } of entries) {
      await Course.updateOne(
        { _id: ids.get(code) },
        { prerequisites: course.prerequisites.map((p) => ids.get(p)) },
        { session }
      );
    }
  });

  // 8. Updated courses with new hours: their ongoing/upcoming offerings that need adjusting
  //    (same as update course; see the FRONTEND note above findOfferingsToAdjust)
  const offeringsToAdjust = [];
  for (const doc of hoursChanged) {
    const offerings = await findOfferingsToAdjust(doc._id);
    if (offerings.length) offeringsToAdjust.push({ code: doc.code, offerings });
  }

  return { valid: true, ...summary, offeringsToAdjust };
}

// --- Used by other modules (they call these instead of importing the model) ---

// code is already in the standard form ("CSEN 401"), e.g. from the exported code rule.
// Deleted courses are not found, so no new offerings can be created for them
export async function getCourseByCode(code) {
  const course = await Course.findOne({ code, ...ACTIVE });
  if (!course) throw new NotFoundError(`Course ${code} not found`);
  return course;
}

// Ids of the courses whose code matches, deleted courses included (their old records still point
// to them; e.g. slot-change requests, reqs 44-45).
//   exact code (already in the standard form, "CSEN 401"), or
//   pattern: a RegExp built by the caller (e.g. part of a code, ignoring spaces)
export async function findCourseIdsByCode(codeOrPattern) {
  return Course.distinct('_id', { code: codeOrPattern });
}

// Used by the exams module: the active courses that list any of these courses as a prerequisite
// -> [{ _id, code, name, prerequisites }]
export async function findCoursesRequiring(courseIds) {
  return Course.find({ prerequisites: { $in: courseIds }, ...ACTIVE }).select('code name prerequisites').sort({ code: 1 }).lean();
}

// Several courses by id, sorted by code. Ids that don't exist are simply not returned,
// so callers can compare lengths to detect missing ones.
// Deleted courses are included: callers use this for history (e.g. past offerings)
export async function getCoursesByIds(courseIds) {
  return Course.find({ _id: { $in: courseIds } }).sort({ code: 1 });
}
