// Service: loads the data, applies the rules, throws errors (req 70: eligible courses).
// This module stores nothing (eligibility is always computed, never stored), so it has no model:
// it reads other modules only through their services (guide convention 2).
import { findStudentByStudentId } from '../users/users.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { findCurriculum, getCourseOutcomes } from '../academic-records/academic-records.service.js';
import { getMandatoryCandidates } from '../advising/advising.service.js';
import { findOfferings } from '../courseOfferings/courseOfferings.service.js';
import { canPlanForStudent, isPlannableStudent, completedCodes, listEligibleCourses } from './eligible-courses.rules.js';
import { ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';

// Req 70: the other courses (besides req 61's mandatory candidates) an advising student may take
// in a term. user: the logged-in Advisor (only the student's own) or Coordinator.
export async function getEligibleCourses(user, studentId, termId) {
  // 1. An active advising student (404), the user may plan for them (403), and the term (404)
  const student = await findStudentByStudentId(studentId);
  if (!isPlannableStudent(student)) throw new NotFoundError('Advising student not found');
  if (!canPlanForStudent(user, student)) {
    throw new ForbiddenError(`${student.fullName} is not one of your advising students`);
  }
  const term = await getTermById(termId);

  // 2. Transcript outcomes and the major's catalogue (Team 5), req 61's mandatory candidates
  //    (Team 5), and the term's published offerings (Team 3), all at once
  const [outcomes, curriculum, mandatoryCandidates, offerings] = await Promise.all([
    getCourseOutcomes(student._id),
    findCurriculum(student.major),
    getMandatoryCandidates(student.studentId),
    findOfferings({ termId: term._id, status: 'published' }),
  ]);

  // 3. The published offerings of each course
  const offeringsByCode = {};
  for (const offering of offerings) {
    (offeringsByCode[offering.course.code] ??= []).push({
      offeringId: offering._id,
      eligibleGroups: offering.eligibleGroups.map(({ major, semester }) => ({ major, semester })),
    });
  }

  // 4. The rules decide
  const { courses, excluded } = listEligibleCourses({
    curriculum,
    passedCodes: completedCodes(outcomes.attemptedCodes, outcomes.failed),
    mandatoryCodes: mandatoryCandidates.map((candidate) => candidate.courseCode),
    currentCodes: outcomes.currentCodes,
    termSeason: term.season,
    offeringsByCode,
    currentSemester: student.currentSemester,
  });

  return {
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      major: student.major,
      currentSemester: student.currentSemester,
    },
    term: { _id: term._id, name: term.name, season: term.season },
    courses,
    excluded,
  };
}
