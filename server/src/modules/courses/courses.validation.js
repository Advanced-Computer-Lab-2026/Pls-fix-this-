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
    const parts = value.replace(/\s+/g, '').match(/^([A-Za-z]+)(\d+)$/);
    // A code in the wrong format is already reported by the pattern (Joi still runs this with
    // abortEarly: false); without this it crashed with a second, confusing error
    if (!parts) return value;
    const [, letters, number] = parts;
    // A 5th letter is the variant (CHEMp, PHYSt) and stays lowercase
    const dept =
      letters.length === 5
        ? letters.slice(0, 4).toUpperCase() + letters[4].toLowerCase()
        : letters.toUpperCase();
    return `${dept} ${number}`;
  })
  .messages({
    'string.pattern.base': '{{#label}} must look like "CSEN 102": 2 to 5 letters, then a 3 or 4 digit number',
  });

// Weekly contact hours
const hours = Joi.number().integer().min(0).max(12);

// Each field's shape, written once. No required() or default() here:
// create adds them below, update must not (a missing field there means "leave it unchanged")
const fields = {
  code,
  name: Joi.string().trim().min(2).max(100),

  lectureHours: hours,
  tutorialHours: hours,
  labHours: hours,

  // Always calculated from the hours by the service, so sending it is a mistake (create and update)
  creditHours: Joi.forbidden().messages({
    'any.unknown': "creditHours is calculated from the hours and can't be set",
  }),

  courseType: Joi.string().valid(...COURSE_TYPES),
  faculty: Joi.string().trim().uppercase(),

  // At least one major, and each major listed only once
  recommendedFor: Joi.array()
    .items(
      Joi.object({
        major: Joi.string().valid(...MAJORS).required(),
        semester: Joi.number().integer().min(1).max(10),
      })
    )
    .min(1)
    .unique('major'),

  // At least one season, no repeats
  offeringSeasons: Joi.array().items(Joi.string().valid(...SEASONS)).min(1).unique(),

  // Prerequisite course codes; checked against the database in the service
  prerequisites: Joi.array().items(code),
};

export const createCourseSchema = Joi.object({
  ...fields,
  code: fields.code.required(),
  name: fields.name.required(),
  // Missing hours default to 0
  lectureHours: fields.lectureHours.default(0),
  tutorialHours: fields.tutorialHours.default(0),
  labHours: fields.labHours.default(0),
  courseType: fields.courseType.required(),
  faculty: fields.faculty.required(),
  recommendedFor: fields.recommendedFor.required(),
  offeringSeasons: fields.offeringSeasons.required(),
  prerequisites: fields.prerequisites.default([]),
});

// Update: any subset of fields, at least one, and no defaults
export const updateCourseSchema = Joi.object(fields).min(1);

// POST /api/courses/import: the CSV file's text (the frontend reads the chosen file and sends it)
export const importCoursesSchema = Joi.object({
  csv: Joi.string().trim().min(1).required(),
});

// ?dryRun=true only checks the file and says what would happen, without saving
export const importQuerySchema = Joi.object({
  dryRun: Joi.boolean(),
});

// One imported CSV row, checked exactly like a create body (req 128). Returns { course, problems }
export function checkCourseRow(row) {
  const { value, error } = createCourseSchema.validate(row, { abortEarly: false });
  return { course: value, problems: error ? error.details.map((d) => d.message) : [] };
}

// GET /api/courses filters: all optional; none means the whole catalogue
export const listCoursesQuerySchema = Joi.object({
  courseType: Joi.string().valid(...COURSE_TYPES),
  major: Joi.string().valid(...MAJORS),
  offeringSeason: Joi.string().valid(...SEASONS),
  // Matches part of the code or name, any case: "csen", "programming"
  search: Joi.string().trim().max(100),
});

// :id must be a MongoDB ObjectId
// GET /:id/offerings-to-adjust: the hours the course is about to get (any of them)
export const proposedHoursQuerySchema = Joi.object({ lectureHours: hours, tutorialHours: hours, labHours: hours });

export const idParamSchema = Joi.object({
  id: Joi.string().hex().length(24).required().messages({
    'string.hex': 'id must be a valid ObjectId',
    'string.length': 'id must be a valid ObjectId',
  }),
});
