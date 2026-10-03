// Service: all academic-term logic; the only file that uses the model
import AcademicTerm from './academicTerms.model.js';
import { validateAcademicYear, validateTermDates } from './academicTerms.rules.js';
import { AppError } from '../../core/errors/AppError.js';

function assertValidTerm(term) {
  const errors = [...validateAcademicYear(term.academicYear), ...validateTermDates(term)];
  if (errors.length) throw new AppError(400, errors.join(', '));
}

// Req 16: create an academic term with its registration and advising-season dates
export async function createTerm(data) {
  assertValidTerm(data);
  return AcademicTerm.create(data); // duplicate year + season -> 409 via the error handler
}
