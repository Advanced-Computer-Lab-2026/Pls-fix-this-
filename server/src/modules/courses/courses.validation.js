// Validation: checks the shape of request params, query and body
// Only types, required fields and formats. Never touches the database.
import Joi from 'joi';
import { COURSE_TYPES, MAJORS, SEASONS } from './courses.rules.js';

// Course code: 2-4 department letters, optional p/t variant letter, then the number
// Any case and spacing is accepted and stored in the standard form:
// "csen103" -> "CSEN 103", "chemp 102" -> "CHEMp 102", "DMET603" -> "DMET 603"
// Exported so other modules (e.g. courseOfferings) accept course codes the same way
export const code = Joi.string()
  .trim()
  .pattern(/^[A-Za-z]{2,5}\s*\d{3,4}$/)
  .custom((value) => {
    const match = value.replace(/\s+/g, '').match(/^([A-Za-z]+)(\d+)$/);
    if (!match) return value; // not a code: the pattern rule above already reports it
    const [, letters, number] = match;
    // A 5th letter is the variant (CHEMp, PHYSt) and stays lowercase
    const dept =
      letters.length === 5
        ? letters.slice(0, 4).toUpperCase() + letters[4].toLowerCase()
        : letters.toUpperCase();
    return `${dept} ${number}`;
  })
  .messages({ 'string.pattern.base': '{{#label}} must look like "CSEN 102"' });

// Weekly contact hours; missing hours default to 0
const hours = Joi.number().integer().min(0).max(12).default(0);

export const createCourseSchema = Joi.object({
  code: code.required(),
  name: Joi.string().trim().min(2).max(100).required(),

  lectureHours: hours,
  tutorialHours: hours,
  labHours: hours,

  courseType: Joi.string().valid(...COURSE_TYPES).required(),
  faculty: Joi.string().trim().uppercase().required(),

  // At least one major, and each major listed only once
  recommendedFor: Joi.array()
    .items(
      Joi.object({
        major: Joi.string().valid(...MAJORS).required(),
        semester: Joi.number().integer().min(1).max(10),
      })
    )
    .min(1)
    .unique('major')
    .required(),

  // At least one season, no repeats
  offeringSeasons: Joi.array().items(Joi.string().valid(...SEASONS)).min(1).unique().required(),

  // Prerequisite course codes; checked against the database in the service
  prerequisites: Joi.array().items(code).default([]),
});

// ---------- Req 128: importing courses from a CSV file ----------

// The CSV's header row. Lists inside a cell use ";" between items and ":" inside an item:
//   recommendedFor   CSEN:5;DMET:7      (major:semester; the semester may be left out for electives)
//   offeringSeasons  Winter;Spring
//   prerequisites    CSEN 202;CSEN 301
export const CSV_REQUIRED_COLUMNS = [
  'code', 'name', 'lectureHours', 'tutorialHours', 'labHours',
  'courseType', 'faculty', 'recommendedFor', 'offeringSeasons',
];
// creditHours is optional; when given it must equal lecture + tutorial + lab hours
export const CSV_OPTIONAL_COLUMNS = ['creditHours', 'prerequisites'];

// Problems with the header row: missing, unknown (usually a typo) or repeated columns
export function checkCsvColumns(columns) {
  const known = [...CSV_REQUIRED_COLUMNS, ...CSV_OPTIONAL_COLUMNS];
  const problems = [];
  const missing = CSV_REQUIRED_COLUMNS.filter((name) => !columns.includes(name));
  if (missing.length) problems.push(`Missing column(s): ${missing.join(', ')}`);
  const unknown = columns.filter((name) => !known.includes(name));
  if (unknown.length) problems.push(`Unknown column(s): ${unknown.join(', ')} (expected: ${known.join(', ')})`);
  const repeated = columns.filter((name, i) => columns.indexOf(name) !== i);
  if (repeated.length) problems.push(`Repeated column(s): ${[...new Set(repeated)].join(', ')}`);
  return problems;
}

// "a;b; c" -> ["a", "b", "c"]; empty cell -> []
const list = (cell) => (cell ? cell.split(';').map((item) => item.trim()).filter(Boolean) : []);

// One CSV row (column name -> cell text) -> the same shape createCourseSchema accepts.
// Empty cells are left out, so optional values fall back to their defaults (e.g. 0 lab hours).
export function csvRowToCourse(row) {
  const course = {};
  for (const [column, cell] of Object.entries(row)) {
    if (cell !== '') course[column] = cell;
  }
  if ('courseType' in course) course.courseType = course.courseType.toLowerCase();
  course.recommendedFor = list(row.recommendedFor).map((item) => {
    const [major, semester] = item.split(':').map((part) => part.trim());
    return semester ? { major: major.toUpperCase(), semester } : { major: major.toUpperCase() };
  });
  course.offeringSeasons = list(row.offeringSeasons).map(
    (season) => season.charAt(0).toUpperCase() + season.slice(1).toLowerCase()
  );
  course.prerequisites = list(row.prerequisites);
  return course;
}

// A CSV row = a new course, plus the optional creditHours check column
export const importCourseRowSchema = createCourseSchema.keys({
  creditHours: Joi.number().integer().min(1).max(36),
});

// GET /api/courses filters: all optional; none means the whole catalogue
export const listCoursesQuerySchema = Joi.object({
  courseType: Joi.string().valid(...COURSE_TYPES),
  major: Joi.string().valid(...MAJORS),
  offeringSeason: Joi.string().valid(...SEASONS),
  // Matches part of the code or name, any case: "csen", "programming"
  search: Joi.string().trim().max(100),
});

// :id must be a MongoDB ObjectId
export const idParamSchema = Joi.object({
  id: Joi.string().hex().length(24).required().messages({
    'string.hex': 'id must be a valid ObjectId',
    'string.length': 'id must be a valid ObjectId',
  }),
});
