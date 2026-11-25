// Service: all business logic; the only file that uses the model
import AcademicRecord from './academic-records.model.js';
import { cairoCalendarDate } from '../../core/utils/cairoDate.js';
import { findStudents } from '../users/users.service.js';
import { listCourses } from '../courses/courses.service.js';
import { getCurrentTerm } from '../academicTerms/academicTerms.service.js';
import { getProcessedCourses } from '../schedules/schedules.service.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  canViewAcademicRecord,
  summarizeOutcomes,
  computeRemainingCourses,
  buildYearTranscript,
  sortAcademicYears,
  toTranscriptRow,
  buildTermHistory,
} from './academic-records.rules.js';
import { renderTranscriptPdf } from '../../shared/services/pdf.service.js';

const EMPTY_RECORD = { entries: [] };

// Students are read only through users.service (comes with the advisor populated).
// A deactivated student is not found, the same as in the advising list and details (reqs 50-53).
async function findStudent(studentId) {
  const [student] = await findStudents({ studentId, isActive: true });
  if (!student) throw new AppError(404, `Student ${studentId} not found`);
  return student;
}

// --- Course catalogue (Team 3) ----------------------------------------------

// The active catalogue courses of a major (deleted courses are left out by Team 3), each with
// the semester it is recommended in for that major (none for electives and language courses)
export async function findCurriculum(major) {
  const courses = await listCourses({ major });
  return courses.map((c) => ({
    code: c.code,
    name: c.name,
    creditHours: c.creditHours,
    courseType: c.courseType,
    recommendedSemester: c.recommendedFor.find((entry) => entry.major === major)?.semester ?? null,
    offeringSeasons: c.offeringSeasons,
    prerequisites: c.prerequisites.map((p) => ({ code: p.code, name: p.name })),
  }));
}

// --- Current courses (Teams 3 and 4) ----------------------------------------

// The courses of the student's processed schedule in the term running today; [] when no term
// is running or the student has no processed schedule in it
async function findCurrentCourses(studentObjectId) {
  const term = await getCurrentTerm();
  if (!term) return [];
  const courses = await getProcessedCourses(studentObjectId, term._id);
  return courses.map((course) => ({
    courseCode: course.code,
    courseName: course.name,
    creditHours: course.creditHours,
    academicYear: term.academicYear,
    season: term.season,
  }));
}

function toProfile(student) {
  const advisor = student.advisorId;
  return {
    studentId: student.studentId,
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    faculty: student.faculty,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    assignedAdvisor: advisor ? { fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
  };
}

// Loads the student + their record and enforces who may see it
async function loadAuthorized(user, studentId) {
  const student = await findStudent(studentId);
  if (!canViewAcademicRecord(user, student)) {
    throw new AppError(403,'You are not allowed to view this academic record');
  }
  const record = await AcademicRecord.findOne({ student: student._id }).lean();
  return { student, record: record || EMPTY_RECORD };
}

// --- For other modules (no access check) ------------------------------------

// One student's record, or an empty one if nothing is recorded yet
async function findRecord(studentObjectId) {
  return (await AcademicRecord.findOne({ student: studentObjectId }).lean()) || EMPTY_RECORD;
}

// Every graded attempt in the student's record ([] when there is no record). Used by Team 2's
// probation warning (req 118) to work out the standing at the end of each semester.
export async function getRecordEntries(studentObjectId) {
  return (await findRecord(studentObjectId)).entries;
}

// Latest failed attempt of each course, codes of passed courses, every course code with any attempt,
// and this term's registrations
export async function getCourseOutcomes(studentObjectId) {
  const [record, currentCourses] = await Promise.all([
    findRecord(studentObjectId),
    findCurrentCourses(studentObjectId),
  ]);
  const { failed, completed, completedHours } = summarizeOutcomes(record.entries);
  return {
    failed,
    passedCodes: completed.map((e) => e.courseCode),
    completedHours,
    attemptedCodes: [...new Set(record.entries.map((e) => e.courseCode))],
    currentCodes: currentCourses.map((c) => c.courseCode),
  };
}

// Graduation plans (req 103): the courses the student passed, is taking in the running term
// and still has to take (the same remaining courses req 54 shows), plus passed electives.
// failedCodes: courses whose latest attempt did not pass (F, FF or FA), for the exit-exam rule (107)
export async function getRemainingCourseContext(studentObjectId, major) {
  const [record, currentCourses, curriculum] = await Promise.all([
    findRecord(studentObjectId),
    findCurrentCourses(studentObjectId),
    findCurriculum(major),
  ]);
  const { completed, failed } = summarizeOutcomes(record.entries);
  const passedCodes = new Set(completed.map((e) => e.courseCode));
  const currentCodes = new Set(currentCourses.map((c) => c.courseCode));
  return {
    passedCodes: [...passedCodes],
    currentCodes: [...currentCodes],
    failedCodes: failed.map((e) => e.courseCode),
    remainingCourses: computeRemainingCourses(curriculum, passedCodes, currentCodes),
    passedElectives: curriculum.filter((c) => c.courseType === 'elective' && passedCodes.has(c.code)).length,
  };
}

// Cumulative GPA calculated from the record, the same figure req 54 shows (null with no grades)
export async function getCumulativeGpa(studentObjectId) {
  return summarizeOutcomes((await findRecord(studentObjectId)).entries).gpa;
}

// --- Req 54: academic history -----------------------------------------------

export async function getAcademicHistory(user, studentId) {
  const { student, record } = await loadAuthorized(user, studentId);
  const { completed, failed, gpa, completedHours } = summarizeOutcomes(record.entries);

  const [curriculum, currentCourses] = await Promise.all([
    findCurriculum(student.major),
    findCurrentCourses(student._id),
  ]);
  const remaining = computeRemainingCourses(
    curriculum,
    new Set(completed.map((e) => e.courseCode)),
    new Set(currentCourses.map((c) => c.courseCode))
  );

  return {
    student: { ...toProfile(student), gpa, completedHours },
    completedCourses: completed.map(toTranscriptRow),
    currentCourses,
    remainingCourses: remaining.map(toRemainingCourse),
    // Courses whose latest attempt failed (F, FF or FA): the student has to take them again
    failedCourses: failed.map(toTranscriptRow),
    // Every attempt by semester, newest first, with each semester's GPA and hours
    terms: buildTermHistory(record.entries),
  };
}

// Same course keys as completedCourses and currentCourses (courseCode, courseName)
function toRemainingCourse({ code, name, prerequisites, ...details }) {
  return {
    courseCode: code,
    courseName: name,
    ...details, // creditHours, courseType, recommendedSemester, offeringSeasons
    prerequisites: prerequisites.map((p) => ({ courseCode: p.code, courseName: p.name })),
  };
}

// --- Req 55: transcript by academic year ------------------------------------

export async function listAttendedYears(user, studentId) {
  const { record } = await loadAuthorized(user, studentId);
  return sortAcademicYears(record.entries.map((e) => e.academicYear));
}

export async function getTranscript(user, studentId, academicYear) {
  const { student, record } = await loadAuthorized(user, studentId);
  const attended = sortAcademicYears(record.entries.map((e) => e.academicYear));
  if (!attended.includes(academicYear)) {
    throw new AppError(404, `No transcript for academic year ${academicYear}`);
  }
  return {
    student: toProfile(student),
    attendedYears: attended,
    ...buildYearTranscript(record.entries, academicYear),
  };
}

// --- Req 56: transcript PDF -------------------------------------------------

// Takes a transcript returned by getTranscript, so access is already checked
export function writeTranscriptPdf(transcript, stream) {
  const { student, academicYear } = transcript;
  const fmt = (gpa) => (gpa == null ? '-' : gpa.toFixed(2));
  const today = new Date();

  renderTranscriptPdf(stream, {
    letterhead: { name: 'German University in Cairo', unit: 'Academic Advising · Advisely' },
    title: 'Academic Transcript',
    details: [
      ['Name', student.fullName],
      ['Student ID', student.studentId],
      ['Faculty', student.faculty],
      ['Major', student.major],
      ['Current semester', String(student.currentSemester ?? '-')],
      ['Advisor', student.assignedAdvisor?.fullName ?? '-'],
      ['Academic year', academicYear],
    ],
    tables: transcript.sections.map((section) => ({
      heading: `${section.title} ${academicYear}`,
      note: `${section.courses.length} course${section.courses.length === 1 ? '' : 's'}`,
      // Fractions of the page width
      columns: [
        { header: 'Code', key: 'courseCode', width: 0.13 },
        { header: 'Course', key: 'courseName', width: 0.45 },
        { header: 'Term', key: 'season', width: 0.12 },
        { header: 'Hours', key: 'creditHours', width: 0.1, align: 'right' },
        { header: 'Grade', key: 'grade', width: 0.1, align: 'right' },
        { header: 'Points', key: 'gradePoints', width: 0.1, align: 'right' },
      ],
      rows: section.courses,
      // The season's GPA, the closing row: its hours under Hours and its GPA under Points (as on the web)
      total: { courseName: `${section.title} ${academicYear} GPA`, creditHours: section.creditHours, gradePoints: fmt(section.gpa) },
    })),
    summary: [
      ['Year GPA', fmt(transcript.yearGpa)],
      ['Cumulative GPA', fmt(transcript.cumulativeGpa)],
      ['Cumulative completed hours', String(transcript.cumulativeCompletedHours)],
    ],
    footer: {
      left: `Generated electronically by Advisely on ${cairoCalendarDate(today)}`,
      right: `Student ID ${student.studentId}  ·  Page 1 of 1`,
    },
  });
}
