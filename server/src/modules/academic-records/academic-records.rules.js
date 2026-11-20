// Rules: pure business functions with no database access

// Values used by the User model (role and studentType)
export const ROLES = {
  STUDENT: 'student',
  ADVISOR: 'advisor',
  COORDINATOR: 'coordinator',
};
export const ADVISING_STUDENT_TYPE = 'advising';

// Team 3's term seasons (Winter, Spring, Summer Round 1, Summer Round 2), in calendar order
import { SEASONS } from '../academicTerms/academicTerms.rules.js';

export { SEASONS };
export const ATTEMPTS = ['Regular', 'First Makeup', 'Second Makeup'];

// GUC (German) grading scale: 0.7 is the best grade, 4.0 the lowest pass, 5.0 a fail.
// FF = failed the final exam, FA = failed due to absence.
export const GRADE_POINTS = {
  'A+': 0.7, A: 1.0, 'A-': 1.3,
  'B+': 1.7, B: 2.0, 'B-': 2.3,
  'C+': 2.7, C: 3.0, 'C-': 3.3,
  'D+': 3.7, D: 4.0,
  F: 5.0, FF: 5.0, FA: 5.0,
};
export const GRADES = Object.keys(GRADE_POINTS);
const LOWEST_PASS = 4.0;

export function isPassingGrade(grade) {
  return GRADE_POINTS[grade] <= LOWEST_PASS;
}

// --- Access -----------------------------------------------------------------

// Only advising students have an academic record here. They see only their own;
// Advisors and Coordinators see any advising student. `student` is a User document.
export function canViewAcademicRecord(user, student) {
  if (!user || !student) return false;
  if (student.role !== ROLES.STUDENT || student.studentType !== ADVISING_STUDENT_TYPE) return false;
  if (user.role === ROLES.ADVISOR || user.role === ROLES.COORDINATOR) return true;
  if (user.role === ROLES.STUDENT) return String(student._id) === String(user.id);
  return false;
}

// --- Academic years ---------------------------------------------------------

const ACADEMIC_YEAR = /^(\d{4})\/(\d{4})$/;

// "2023/2024" (Team 3's term format): two consecutive years, the second one year after the first
export function isAcademicYear(value) {
  const match = ACADEMIC_YEAR.exec(value ?? '');
  return match != null && Number(match[2]) === Number(match[1]) + 1;
}

// --- Ordering ---------------------------------------------------------------

// "2023/2024" -> 2023
function yearStart(academicYear) {
  return Number(academicYear.split('/')[0]);
}

// Chronological order: year, then Winter -> Spring -> Summer rounds, then regular -> makeups
export function compareAttempts(a, b) {
  return (
    yearStart(a.academicYear) - yearStart(b.academicYear) ||
    SEASONS.indexOf(a.season) - SEASONS.indexOf(b.season) ||
    ATTEMPTS.indexOf(a.attempt) - ATTEMPTS.indexOf(b.attempt)
  );
}

export function sortAcademicYears(years) {
  return [...new Set(years)].sort((a, b) => yearStart(a) - yearStart(b));
}

// --- GPA & course outcomes --------------------------------------------------

// Credit-weighted average of grade points, rounded to 2 decimals (null if no hours)
export function computeGpa(entries) {
  let hours = 0;
  let points = 0;
  for (const e of entries) {
    hours += e.creditHours;
    points += GRADE_POINTS[e.grade] * e.creditHours;
  }
  return hours === 0 ? null : Math.round((points / hours) * 100) / 100;
}

// The latest attempt of each course is the one that counts
export function latestAttemptPerCourse(entries) {
  const latest = new Map();
  for (const e of [...entries].sort(compareAttempts)) latest.set(e.courseCode, e);
  return [...latest.values()];
}

// Completed/failed courses, cumulative GPA and completed hours from transcript entries
export function summarizeOutcomes(entries) {
  const counted = latestAttemptPerCourse(entries);
  const completed = counted.filter((e) => isPassingGrade(e.grade));
  const failed = counted.filter((e) => !isPassingGrade(e.grade));
  return {
    completed,
    failed,
    gpa: computeGpa(counted),
    completedHours: completed.reduce((sum, e) => sum + e.creditHours, 0),
  };
}

// Catalogue courses the student still has to take: not passed and not currently registered
export function computeRemainingCourses(curriculum, passedCodes, currentCodes) {
  return curriculum.filter(
    (course) => !passedCodes.has(course.code) && !currentCodes.has(course.code)
  );
}

// --- Transcript -------------------------------------------------------------

// Transcript of one academic year: Winter, Spring and both Summer rounds' regular results,
// then first- and second-makeup results. Empty sections are left out.
export function buildYearTranscript(entries, academicYear) {
  const yearEntries = entries.filter((e) => e.academicYear === academicYear);
  const sectionDefs = [
    ...SEASONS.map((season) => ({
      title: season,
      match: (e) => e.attempt === 'Regular' && e.season === season,
    })),
    ...ATTEMPTS.slice(1).map((attempt) => ({
      title: attempt,
      match: (e) => e.attempt === attempt,
    })),
  ];

  const sections = sectionDefs
    .map(({ title, match }) => {
      const sectionEntries = yearEntries.filter(match).sort(compareAttempts);
      return {
        title,
        courses: sectionEntries.map(toTranscriptRow),
        creditHours: sectionEntries.reduce((sum, e) => sum + e.creditHours, 0),
        gpa: computeGpa(sectionEntries),
      };
    })
    .filter((s) => s.courses.length > 0);

  // Cumulative figures as they stood at the end of this academic year
  const upToYear = entries.filter((e) => yearStart(e.academicYear) <= yearStart(academicYear));
  const cumulative = summarizeOutcomes(upToYear);

  return {
    academicYear,
    sections,
    yearGpa: computeGpa(latestAttemptPerCourse(yearEntries)),
    cumulativeGpa: cumulative.gpa,
    cumulativeCompletedHours: cumulative.completedHours,
  };
}

// Req 54 (history by semester): every graded attempt grouped by term (academic year + season),
// newest term first, each with its GPA (every attempt in it, failed ones too) and its hours.
// Inside a term: regular results first, then makeups, by course code.
export function buildTermHistory(entries) {
  const terms = new Map();
  for (const e of entries) {
    const key = `${e.academicYear}|${e.season}`;
    if (!terms.has(key)) terms.set(key, { academicYear: e.academicYear, season: e.season, entries: [] });
    terms.get(key).entries.push(e);
  }
  return [...terms.values()]
    .sort((a, b) => -compareAttempts({ ...a, attempt: 'Regular' }, { ...b, attempt: 'Regular' }))
    .map(({ academicYear, season, entries: termEntries }) => ({
      academicYear,
      season,
      gpa: computeGpa(termEntries),
      creditHours: termEntries.reduce((sum, e) => sum + e.creditHours, 0),
      courses: [...termEntries]
        .sort((a, b) => ATTEMPTS.indexOf(a.attempt) - ATTEMPTS.indexOf(b.attempt) || a.courseCode.localeCompare(b.courseCode))
        .map(toTranscriptRow),
    }));
}

export function toTranscriptRow(e) {
  return {
    courseCode: e.courseCode,
    courseName: e.courseName,
    creditHours: e.creditHours,
    season: e.season,
    attempt: e.attempt,
    grade: e.grade,
    gradePoints: GRADE_POINTS[e.grade],
    passed: isPassingGrade(e.grade),
  };
}
