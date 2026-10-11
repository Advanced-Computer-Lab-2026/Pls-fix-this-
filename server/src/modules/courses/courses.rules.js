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

// When an offering's term runs compared to now: 'past', 'ongoing' or 'upcoming'
// Only the term's start and end dates matter here (registration dates don't)
export function termTiming(term, now = new Date()) {
  if (now > new Date(term.endDate)) return 'past';
  if (now >= new Date(term.startDate)) return 'ongoing';
  return 'upcoming';
}

// Returns the codes that were requested but not found in the database
// e.g. findMissingCodes(['CSEN 202', 'CSEN 999'], ['CSEN 202']) -> ['CSEN 999']
export function findMissingCodes(requested, found) {
  return requested.filter((code) => !found.includes(code));
}

// Checks a course against the university rules: a new one, or an existing one after an update
// (given the merged result, with prerequisites as codes)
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

  // A course runs in odd semesters (Winter) or even semesters (Spring), never both (TA).
  // Summer is for retakes and can be added to either, e.g. ["Winter", "Summer"].
  // The one exception: humanities courses (English, German, ...) are given every term, so they
  // may be offered in both Winter and Spring.
  const everyTerm = course.courseType === 'huma';
  if (!everyTerm && course.offeringSeasons.includes('Winter') && course.offeringSeasons.includes('Spring')) {
    problems.push(
      'A course is offered in Winter (odd semesters) or Spring (even semesters), not both; ' +
        'Summer can be added to either for retakes. Only humanities courses run in both'
    );
  }

  // So its recommended semesters (one per major) must all be odd or all be even
  // (DMET 502: DMET 5 and CSEN 7 is fine; CSEN 4 and DMET 5 is not). Humanities courses are exempt
  const semesters = course.recommendedFor.filter((r) => r.semester != null);
  const parities = new Set(semesters.map((r) => r.semester % 2));
  if (!everyTerm && parities.size > 1) {
    const list = semesters.map((r) => `${r.major} ${r.semester}`).join(', ');
    problems.push(
      `The recommended semesters (${list}) mix odd and even semesters; a course runs in Winter (odd) ` +
        'or Spring (even) only'
    );
  }

  return problems;
}

// Would giving courseId these prerequisites create a loop (A needs B, B needs A)?
// graph maps each course id to the ids of its current prerequisites.
// Follows the chain from each new prerequisite; reaching courseId again means a loop.
// Returns the loop as a list of ids (courseId first and last), or null if there is none.
// e.g. CSEN 102 -> CSEN 202 -> CSEN 102
export function findPrerequisiteCycle(courseId, newPrerequisites, graph) {
  const visited = new Set();

  function walk(id, path) {
    if (id === courseId) return [...path, id];
    if (visited.has(id)) return null;
    visited.add(id);
    for (const next of graph.get(id) ?? []) {
      const loop = walk(next, [...path, id]);
      if (loop) return loop;
    }
    return null;
  }

  for (const id of newPrerequisites) {
    const loop = walk(id, [courseId]);
    if (loop) return loop;
  }
  return null;
}

// --- Importing courses from a CSV file (req 128) ---

// The columns a course CSV may have; the first six are required. Lists inside a cell use ";":
//   recommendedFor  "CSEN:5;DMET:7" (major:semester, semester optional: "CSEN")
//   offeringSeasons "Winter;Spring"
//   prerequisites   "CSEN 102;MATH 103"
// creditHours is optional and only checked against lecture + tutorial + lab hours
export const IMPORT_COLUMNS = [
  'code', 'name', 'courseType', 'faculty', 'recommendedFor', 'offeringSeasons',
  'lectureHours', 'tutorialHours', 'labHours', 'creditHours', 'prerequisites',
];
const REQUIRED_IMPORT_COLUMNS = IMPORT_COLUMNS.slice(0, 6);

// Column names match in any case and spacing: "Lecture Hours", "lecture_hours" = lectureHours
const columnKey = (name) => name.toLowerCase().replace(/[\s_-]/g, '');

// Matches the header row to the known columns. Returns { columns: { field: index }, problems }
export function checkImportHeader(header) {
  const known = new Map(IMPORT_COLUMNS.map((field) => [columnKey(field), field]));
  const columns = {};
  const unknown = [];
  const repeated = [];
  header.forEach((name, index) => {
    const field = known.get(columnKey(name));
    if (!field) unknown.push(name || `(empty name, column ${index + 1})`);
    else if (field in columns) repeated.push(name);
    else columns[field] = index;
  });

  const missing = REQUIRED_IMPORT_COLUMNS.filter((field) => !(field in columns));
  const problems = [];
  if (missing.length) problems.push(`Missing column(s): ${missing.join(', ')}`);
  if (unknown.length) problems.push(`Unknown column(s): ${unknown.join(', ')}`);
  if (repeated.length) problems.push(`Repeated column(s): ${repeated.join(', ')}`);
  return { columns, problems };
}

const splitList = (cell) => cell.split(';').map((part) => part.trim()).filter(Boolean);

// One row's cells as a course body (the same shape create takes), plus what the body can't show.
// Empty cells are left out, so create's defaults (hours = 0) and "is required" messages apply.
// Returns { course, creditHours (number or null), problems }
export function readImportRow(columns, cells, columnCount) {
  const problems = [];
  if (cells.length !== columnCount) {
    problems.push(`The row has ${cells.length} values but the header has ${columnCount} columns`);
  }

  const course = {};
  let creditHours = null;
  for (const [field, index] of Object.entries(columns)) {
    const cell = (cells[index] ?? '').trim();
    if (!cell) continue;

    if (field === 'creditHours') {
      // Only compared with the sum of the hours, but it still has to be a sensible number
      if (!Number.isInteger(Number(cell))) problems.push(`creditHours "${cell}" must be a whole number`);
      else if (Number(cell) < 0) problems.push(`creditHours ${cell} can't be negative`);
      else creditHours = Number(cell);
    } else if (field === 'recommendedFor') {
      course.recommendedFor = splitList(cell).map((part) => {
        const [major, semester] = part.split(':').map((s) => s.trim());
        return semester === undefined ? { major } : { major, semester };
      });
    } else if (field === 'offeringSeasons' || field === 'prerequisites') {
      course[field] = splitList(cell);
    } else {
      course[field] = cell;
    }
  }
  return { course, creditHours, problems };
}

// Codes that appear in more than one row: Map code -> [row numbers]
export function findRepeatedCodes(rows) {
  const byCode = new Map();
  for (const { row, code } of rows) {
    if (!code) continue;
    byCode.set(code, [...(byCode.get(code) ?? []), row]);
  }
  return new Map([...byCode].filter(([, lines]) => lines.length > 1));
}
