// Validation: checks the shape of request params, query and body
import { AppError } from '../../core/errors/AppError.js';

const STUDENT_ID = /^\d{2}-\d{4,5}$/; // e.g. 58-1001 or 64-12345
const ACADEMIC_YEAR = /^(\d{4})-(\d{4})$/; // e.g. 2023-2024

export function validateStudentId(req, res, next) {
  if (!STUDENT_ID.test(req.params.studentId)) {
    throw new AppError(400, 'Student ID must use the XX-XXXX format, for example 58-1001');
  }
  next();
}

export function validateAcademicYear(req, res, next) {
  const match = ACADEMIC_YEAR.exec(req.query.year ?? '');
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    throw new AppError(400, 'Query parameter "year" must be an academic year such as 2023-2024');
  }
  next();
}
