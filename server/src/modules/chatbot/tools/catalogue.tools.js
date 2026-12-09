// Tool: the faculty's course catalogue (both student types), the same list GET /api/courses gives any
// signed-in user. Not the student's data: every active course, with optional filters.
import Joi from 'joi';
import { listCourses } from '../../courses/courses.service.js';
import { code as courseCodeSchema, listCoursesQuerySchema } from '../../courses/courses.validation.js';
import { COURSE_TYPES, MAJORS, SEASONS } from '../../courses/courses.rules.js';
import { CATALOGUE_LIST_UP_TO, catalogueAnswer, recommendedInSemester } from '../chatbot.rules.js';

// The courses module's own filters, plus the recommended semester (filtered here: the service has none)
const inputSchema = listCoursesQuerySchema.keys({ semester: Joi.number().integer().min(1).max(10) });

// Models sometimes send optional inputs as "" or null: those mean "no filter"
const givenOnly = (input) => Object.fromEntries(Object.entries(input).filter(([, value]) => value !== '' && value != null));

export const catalogueTools = [
  {
    name: 'get_course_catalogue',
    description:
      "The faculty's course catalogue: every course in Advisely, not only the student's. For each course: code, name, credit hours, type (core, elective or humanities), the majors and semesters it is recommended for, the seasons it is offered in and its prerequisites. Every input is optional; with none it lists the whole catalogue (one line per course when many match). Use it for 'what courses are there', 'which DMET courses are in semester 5', 'what electives are there', 'what are the prerequisites of CSEN 701', 'how many credit hours is X', 'is X offered in summer'. It does not say whether a course runs this term, its groups or seats, or whether the student may take it.",
    schema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: "Part of a course code or name, e.g. 'CSEN 701', 'CSEN 7' or 'networks'" },
        major: { type: 'string', enum: MAJORS, description: 'Only courses recommended for this major' },
        semester: {
          type: 'integer',
          minimum: 1,
          maximum: 10,
          description: 'Only courses recommended for this semester (of the given major, else of any major)',
        },
        courseType: { type: 'string', enum: COURSE_TYPES, description: 'core, elective or huma (humanities)' },
        offeringSeason: { type: 'string', enum: SEASONS, description: 'Only courses offered in this season' },
      },
      additionalProperties: false,
    },
    // catalogueAnswer already limits the list; this only stops compactResult cutting it at 25
    maxItems: CATALOGUE_LIST_UP_TO,
    async run(ctx, input = {}) {
      const { value, error } = inputSchema.validate(givenOnly(input), { abortEarly: false });
      if (error) return { error: error.details.map((detail) => detail.message).join(', ') };
      const { semester, ...filters } = value;
      // A whole code in any form ("csen701") is searched in the catalogue's form ("CSEN 701")
      if (filters.search) {
        const asCode = courseCodeSchema.validate(filters.search);
        if (!asCode.error) filters.search = asCode.value;
      }
      let courses = await listCourses(filters);
      if (semester) courses = recommendedInSemester(courses, semester, filters.major);
      const searchedFor = { ...filters, ...(semester && { semester }) };
      return {
        searchedFor: Object.keys(searchedFor).length ? searchedFor : 'the whole catalogue',
        ...catalogueAnswer(courses),
      };
    },
  },
];
