// Validation: checks the shape of request params, query and body
import { AppError } from '../../core/errors/AppError.js';
import { isAcademicYear } from './academic-records.rules.js';

const STUDENT_ID = /^\d{2}-\d{4,5}$/; // e.g. 58-1001 or 64-12345

export function validateStudentId(req, res, next) {
  if (!STUDENT_ID.test(req.params.studentId)) {
    throw new AppError(400, 'Student ID must use the XX-XXXX format, for example 58-1001');
  }
  next();
}

export function validateAcademicYear(req, res, next) {
  if (!isAcademicYear(req.query.year)) {
    throw new AppError(400, 'Query parameter "year" must be an academic year such as 2023/2024');
  }
  next();
}
