// Service: all business logic; the only file that uses the model
// Fetches data, applies the rules, saves, and throws errors. Never sees req or res.
import mongoose from 'mongoose';
import { parse } from 'csv-parse/sync';
import Course from './courses.model.js';
import {
  checkNewCourse, findMissingCodes, calcCreditHours, checkCreditHours, findRepeatedCodes,
} from './courses.rules.js';
import { checkCsvColumns, csvRowToCourse, importCourseRowSchema } from './courses.validation.js';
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
// Req 128: import courses from a CSV file (the uploaded file's bytes).
// Every row is checked first; if any row is invalid, nothing is saved and every row's errors are
// returned (400, { message, errors: [{ row, code, errors }] }). Otherwise new codes are created and
// existing codes updated, all in one transaction.
export async function importCourses(fileBuffer) {
  // 1. Read the file: the first line is the header, row numbers match the lines in a spreadsheet
  let lines;
  try {
    lines = parse(fileBuffer, { bom: true, trim: true, skip_empty_lines: true, relax_column_count: true, info: true });
  } catch (err) {
    throw new AppError(400, `Could not read the CSV file: ${err.message}`);
  }
  if (lines.length === 0) throw new AppError(400, 'The CSV file is empty');

  const [{ record: columns }, ...dataLines] = lines;
  const columnProblems = checkCsvColumns(columns);
  if (columnProblems.length) {
    throw new AppError(400, 'The CSV header is not valid', [{ row: 1, errors: columnProblems }]);
  }
  if (dataLines.length === 0) throw new AppError(400, 'The CSV file has no course rows');

  // 2. Check every row on its own: shape (same schema as creating one course), then the rules
  const rowErrors = new Map(); // row number -> { row, code, errors }
  const addError = (row, code, message) => {
    if (!rowErrors.has(row)) rowErrors.set(row, { row, code, errors: [] });
    rowErrors.get(row).errors.push(message);
  };
  const valid = []; // [{ row, course }]: rows whose cells have the right shape (they may still break a rule)

  for (const { record, info } of dataLines) {
    const row = info.lines;
    if (record.length !== columns.length) {
      addError(row, record[0], `has ${record.length} cells, but the header has ${columns.length}`);
      continue;
    }
    const cells = Object.fromEntries(columns.map((name, i) => [name, record[i]]));
    const { value, error } = importCourseRowSchema.validate(csvRowToCourse(cells), { abortEarly: false });
    if (error) {
      error.details.forEach((detail) => addError(row, cells.code, detail.message));
      continue;
    }
    [...checkCreditHours(value), ...checkNewCourse(value)].forEach((problem) => addError(row, value.code, problem));
    valid.push({ row, course: value }); // still checked below, so every problem of a row is reported at once
  }

  // 3. Checks across rows: a code only once per file
  const repeated = findRepeatedCodes(valid.map(({ row, course }) => ({ row, code: course.code })));
  for (const [code, rows] of Object.entries(repeated)) {
    for (const row of rows) addError(row, code, `${code} is on rows ${rows.join(', ')}; each course may appear once`);
  }

  // 4. Every prerequisite must be in the catalogue already or in this file
  const codesInFile = new Set(valid.map(({ course }) => course.code));
  const outside = [...new Set(valid.flatMap(({ course }) => course.prerequisites))].filter((c) => !codesInFile.has(c));
  const inCatalogue = (await Course.find({ code: { $in: outside } }).select('code')).map((course) => course.code);
  for (const { row, course } of valid) {
    const missing = findMissingCodes(course.prerequisites.filter((c) => !codesInFile.has(c)), inCatalogue);
    if (missing.length) addError(row, course.code, `Unknown prerequisite(s): ${missing.join(', ')} (not in the catalogue or this file)`);
  }

  // 5. Any error at all: import nothing, report every row
  if (rowErrors.size) {
    const errors = [...rowErrors.values()].sort((a, b) => a.row - b.row);
    throw new AppError(400, `Nothing was imported: ${errors.length} row(s) have errors. Fix them and upload the file again`, errors);
  }

  // 6. Save: create new codes, update existing ones (creditHours always calculated, never taken
  //    from the file), then link prerequisites once every course in the file exists
  const courses = valid.map(({ course }) => course);
  const existingCodes = new Set((await Course.find({ code: { $in: [...codesInFile] } }).select('code')).map((c) => c.code));
  await mongoose.connection.transaction(async (session) => {
    await Course.bulkWrite(
      courses.map(({ prerequisites, creditHours, ...fields }) => ({
        updateOne: {
          filter: { code: fields.code },
          update: { $set: { ...fields, creditHours: calcCreditHours(fields) } },
          upsert: true,
        },
      })),
      { session }
    );

    const allCodes = [...new Set([...codesInFile, ...courses.flatMap((course) => course.prerequisites)])];
    const ids = new Map((await Course.find({ code: { $in: allCodes } }).select('code').session(session))
      .map((course) => [course.code, course._id]));
    await Course.bulkWrite(
      courses.map(({ code, prerequisites }) => ({
        updateOne: { filter: { code }, update: { $set: { prerequisites: prerequisites.map((c) => ids.get(c)) } } },
      })),
      { session }
    );
  });

  const created = courses.filter((course) => !existingCodes.has(course.code)).map((course) => course.code);
  const updated = courses.filter((course) => existingCodes.has(course.code)).map((course) => course.code);
  return { imported: courses.length, created, updated };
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
