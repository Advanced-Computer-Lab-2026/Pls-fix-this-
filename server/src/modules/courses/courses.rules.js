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
