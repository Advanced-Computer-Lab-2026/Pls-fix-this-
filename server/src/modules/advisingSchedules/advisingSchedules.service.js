// Service: loads data, applies the rules, throws errors (advising students' draft schedules).
// The schedules themselves belong to the schedules module, so they are read and created
// through its service (guide convention 2).
import { ScheduleCourse } from './advisingSchedules.model.js';
import { draftBlocker, canOpenDraft, addCourseBlocker } from './advisingSchedules.rules.js';
import {
  findStudentSchedule, createDraftSchedule, getScheduleWeek, touchSchedule,
} from '../schedules/schedules.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { findUserById } from '../users/users.service.js';
import { getStudentPreferences } from '../schedule-preferences/schedule-preferences.service.js';
import { getEligibleCourses } from '../eligible-courses/eligible-courses.service.js';
import { getOfferingById } from '../courseOfferings/courseOfferings.service.js';
import { getCoursesByIds } from '../courses/courses.service.js';
import { AppError, NotFoundError, ForbiddenError, ConflictError } from '../../core/errors/AppError.js';

// The student (404), who may plan for them (403), and that they can have a draft at all (400).
// Shared by every draft action.
async function loadPlannableStudent(studentId, user) {
  const student = await findUserById(studentId);
  if (!student) throw new NotFoundError('Student not found');
  if (!canOpenDraft(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  return student;
}

// req 62 — open (or reopen) an advising student's Draft for a term, with their preferences
export async function openDraftSchedule(studentId, termId, user) {
  // 1. the student and the term must exist (404)
  const student = await loadPlannableStudent(studentId, user);
  const term = await getTermById(termId);

  // 2. one schedule per student per term: the existing one, if any
  let schedule = await findStudentSchedule(student._id, term._id);

  // 3. may a draft be opened? (400 for the wrong student, 409 for a schedule past Draft)
  const blocked = draftBlocker(student, schedule);
  if (blocked && schedule) throw new ConflictError(`${student.fullName} ${blocked}`);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);

  // 4. create it if it does not exist yet
  const created = !schedule;
  if (created) {
    schedule = await createDraftSchedule(student._id, term._id, user.id);
  }

  // 5. its slots (none for a new draft) and the student's preferences (Team 5).
  //    No preferences is not an error: their function returns a message instead
  const { slots, week, daysOff } = await getScheduleWeek(schedule._id);
  const preferences = await getStudentPreferences(user, student.studentId, term._id);

  return {
    created,
    schedule: {
      scheduleId: schedule._id, studentId: student._id, termId: term._id,
      status: schedule.status, slots, week, daysOff,
    },
    preferences,
  };
}

// The courses in a draft, with their code, name and credit hours (looked up, never stored), by code
async function listDraftCourses(scheduleId) {
  const rows = await ScheduleCourse.find({ scheduleId }).lean();
  const courses = await getCoursesByIds(rows.map((row) => row.course));
  const byId = new Map(courses.map((course) => [String(course._id), course]));
  return rows
    .map((row) => {
      const course = byId.get(String(row.course));
      return {
        courseId: row.course,
        courseCode: course?.code,
        courseName: course?.name,
        creditHours: course?.creditHours,
        offeringId: row.offering,
        mandatory: row.mandatory,
      };
    })
    .sort((a, b) => String(a.courseCode).localeCompare(String(b.courseCode)));
}

// req 71 — add an eligible, non-mandatory course to an advising student's Draft.
// Only the course is added: its lecture, tutorial and lab slots (and their seats) are picked later.
export async function addCourse(studentId, termId, offeringId, user) {
  // 1. the student (404 / 403 / 400, as when opening the draft)
  const student = await loadPlannableStudent(studentId, user);
  const blocked = draftBlocker(student, null);
  if (blocked) throw new AppError(400, `${student.fullName} ${blocked}`);

  // 2. what the student may take (Team 3, req 70; also 404 for an unknown term), their schedule
  //    in the term, and the picked offering (404). Team 3's function takes the university id.
  const [eligible, schedule, offering] = await Promise.all([
    getEligibleCourses(user, student.studentId, termId),
    findStudentSchedule(student._id, termId),
    getOfferingById(offeringId),
  ]);
  const [course] = await getCoursesByIds([offering.course]);
  if (!course) throw new NotFoundError('Course not found');
  const draftCourseIds = schedule ? await ScheduleCourse.distinct('course', { scheduleId: schedule._id }) : [];

  // 3. may it be added?
  const problem = addCourseBlocker({
    schedule, eligible, courseId: course._id, courseCode: course.code, offeringId, draftCourseIds,
  });
  if (problem) throw new AppError(problem.status, problem.message);

  // 4. save it; the unique index catches the same course added twice at the same moment
  try {
    await ScheduleCourse.create({
      scheduleId: schedule._id, course: course._id, offering: offering._id, mandatory: false, addedBy: user.id,
    });
  } catch (error) {
    if (error.code === 11000) throw new ConflictError(`${course.code} is already in the draft`);
    throw error;
  }
  await touchSchedule(schedule._id, user.id);

  // 5. the draft's courses, the new one included
  const courses = await listDraftCourses(schedule._id);
  return {
    scheduleId: schedule._id,
    course: courses.find((c) => String(c.courseId) === String(course._id)),
    courses,
  };
}
