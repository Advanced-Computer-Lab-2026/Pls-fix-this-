// Service: all business logic; reads students only through users.service
import { findStudents } from '../users/users.service.js';

// Req 50: every advising student, sorted by student ID
export async function listAdvisingStudents() {
  const students = await findStudents({ studentType: 'advising' });
  return students.map(toListItem);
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
  };
}
