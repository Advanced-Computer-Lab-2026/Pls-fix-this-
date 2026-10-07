// Service: all business logic; reads students only through users.service
import { NotFoundError } from '../../core/errors/AppError.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { findStudents, findStudentById } from '../users/users.service.js';
import { findCurriculum, getCourseOutcomes } from '../academic-records/academic-records.service.js';
import { listMandatoryCandidates } from './advising.rules.js';

// Reqs 50-52: advising students, optionally searched and filtered, sorted by student ID
export async function listAdvisingStudents({ search, advisor, major, reason, status, pendingType } = {}) {
  const filter = { studentType: 'advising' };
  if (search?.trim()) {
    const pattern = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ studentId: pattern }, { fullName: pattern }, { gucEmail: pattern }];
  }
  if (advisor) filter.advisorId = advisor;
  if (major) filter.major = major;
  if (reason) filter.advisingReasons = reason;

  const students = (await findStudents(filter)).map(toListItem);
  return students.filter(
    (student) =>
      (!status || student.scheduleStatus === status) &&
      (!pendingType || student.pendingRequestTypes.includes(pendingType))
  );
}

// Req 53: one advising student's advising details
export async function getAdvisingStudent(id) {
  const student = await findAdvisingStudent(id);
  return { ...toListItem(student), faculty: student.faculty, gpa: student.gpa ?? null };
}

// Req 61: failed and unattended courses the student must take again
export async function getMandatoryCandidates(id) {
  const student = await findAdvisingStudent(id);
  const [outcomes, curriculum] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
  ]);
  return listMandatoryCandidates({ ...outcomes, curriculum, currentSemester: student.currentSemester });
}

async function findAdvisingStudent(id) {
  const student = await findStudentById(id);
  if (!student || student.studentType !== 'advising') throw new NotFoundError('Advising student not found');
  return student;
}

// Derived, never stored. No schedules or requests exist in Sprint 1, so every student is
// not_started with nothing pending; replace with T4's schedules service and Sprint 2 request services.
function getSchedulingState() {
  return { scheduleStatus: 'not_started', pendingRequestTypes: [] };
}

function toListItem(student) {
  const advisor = student.advisorId;
  return {
    id: student._id,
    studentId: student.studentId,
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    advisingReasons: student.advisingReasons ?? [],
    advisor: advisor ? { id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
    ...getSchedulingState(student),
  };
}
