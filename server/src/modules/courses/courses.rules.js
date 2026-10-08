// Rules: pure business functions with no database access
// Same input always gives the same output. No imports, no await, no req/res.

// Allowed values, shared with the model and validation so they are written once
export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const MAJORS = ['CSEN', 'DMET'];
export const SEASONS = ['Winter', 'Spring', 'Summer'];

// Credit hours = lecture + tutorial + lab hours (the "Total Hours" column)
// e.g. MATH 103: 4 + 4 + 0 = 8
// The service calculates it with this function and stores it; clients never send it
export function calcCreditHours({ lectureHours = 0, tutorialHours = 0, labHours = 0 }) {
  return lectureHours + tutorialHours + labHours;
}

// Odd semesters (1, 3, 5, 7, 9) run in Winter, even semesters (2, 4, 6, 8, 10) in Spring
export function seasonForSemester(semester) {
  return semester % 2 === 1 ? 'Winter' : 'Spring';
}

// Returns the codes that were requested but not found in the database
// e.g. findMissingCodes(['CSEN 202', 'CSEN 999'], ['CSEN 202']) -> ['CSEN 999']
export function findMissingCodes(requested, found) {
  return requested.filter((code) => !found.includes(code));
}

// Req 128: a creditHours column, when given, must match the hours it is calculated from
export function checkCreditHours(course) {
  if (course.creditHours == null) return [];
  const total = calcCreditHours(course);
  return course.creditHours === total
    ? []
    : [`creditHours is ${course.creditHours}, but lecture + tutorial + lab hours add up to ${total}`];
}

// Req 128: codes that appear on more than one row -> { code: [row numbers] }
// rows: [{ row, code }]
export function findRepeatedCodes(rows) {
  const rowsByCode = {};
  for (const { row, code } of rows) (rowsByCode[code] ??= []).push(row);
  return Object.fromEntries(Object.entries(rowsByCode).filter(([, list]) => list.length > 1));
}

// Checks a new course against the university rules
// Returns a list of broken rules; an empty list means the course is valid
export function checkNewCourse(course) {
  const problems = [];

  // A course must have some contact hours
  if (calcCreditHours(course) === 0) {
    problems.push('A course needs at least one lecture, tutorial or lab hour');
  }

  // A course cannot require itself
  if (course.prerequisites.includes(course.code)) {
    problems.push('A course cannot be its own prerequisite');
  }

  // The same prerequisite cannot be listed twice
  if (new Set(course.prerequisites).size !== course.prerequisites.length) {
    problems.push('Prerequisites contain duplicates');
  }

  // A course can sit in a different semester per major (DMET 502: DMET sem 5, CSEN sem 7)
  for (const { major, semester } of course.recommendedFor) {
    // Electives and language courses have no fixed semester, core courses must have one
    if (semester == null) {
      if (course.courseType === 'core') {
        problems.push(`Core course needs a recommended semester for ${major}`);
      }
      continue;
    }

    // The recommended semester must fall in a season the course is offered in
    const season = seasonForSemester(semester);
    if (!course.offeringSeasons.includes(season)) {
      problems.push(
        `Semester ${semester} for ${major} runs in ${season}, but the course is not offered in ${season}`
      );
    }
  }

  return problems;
}
