// Service: all academic-term logic; the only file that uses the model
import AcademicTerm from './academicTerms.model.js';
import {
  validateAcademicYear,
  validateTermDates,
  validateSeasonDates,
  isBeforeDeadline,
  getTermPhase,
} from './academicTerms.rules.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';

function assertValidTerm(term) {
  const yearErrors = validateAcademicYear(term.academicYear);
  if (yearErrors.length) throw new AppError(400, yearErrors.join(', '));

  const errors = [...validateTermDates(term), ...validateSeasonDates(term)];
  if (errors.length) throw new AppError(400, errors.join(', '));
}

// No two terms may run at the same time (back-to-back is fine)
async function assertNoOverlap(term, excludeId) {
  const filter = { startDate: { $lt: term.endDate }, endDate: { $gt: term.startDate } };
  if (excludeId) filter._id = { $ne: excludeId }; // when updating, ignore the term itself
  const clash = await AcademicTerm.findOne(filter);
  if (clash) throw new ConflictError(`Term dates overlap with ${clash.name}`);
}

// Req 16: create an academic term with its registration and advising-season dates
export async function createTerm(data) {
  assertValidTerm(data);
  await assertNoOverlap(data);
  return AcademicTerm.create(data); // duplicate year + season -> 409 via the error handler
}

// Req 17: update an academic term's dates (or year / season)
export async function updateTerm(id, changes) {
  const term = await getTermById(id);

  // Check the merged result: one new date can clash with the dates already stored
  term.set(changes);
  assertValidTerm(term.toObject());
  await assertNoOverlap(term, term._id);
  return term.save();
}

// Adds the computed phase (upcoming | registration | ongoing | ended); never stored
function withPhase(term) {
  return { ...term.toJSON(), phase: getTermPhase(term) };
}

// All terms, newest first
export async function listTerms() {
  const terms = await AcademicTerm.find().sort({ startDate: -1 });
  return terms.map(withPhase);
}

// One term with its phase, for the API
export async function getTerm(id) {
  return withPhase(await getTermById(id));
}

// --- Used by other modules (they call these instead of importing the model) ---

export async function getTermById(id) {
  const term = await AcademicTerm.findById(id);
  if (!term) throw new NotFoundError('Academic term not found');
  return term;
}

// The term running on a date (today by default), or null. Terms never overlap, so there is at most one.
export async function getCurrentTerm(now = new Date()) {
  return AcademicTerm.findOne({ startDate: { $lte: now }, endDate: { $gte: now } });
}

// Blocks an action after its deadline; type is 'registration' | 'advising' | 'swap'
export async function assertBeforeDeadline(termId, type) {
  const term = await getTermById(termId);
  if (!isBeforeDeadline(term, type)) {
    throw new ForbiddenError(`The ${type} deadline for ${term.name} has passed`);
  }
  return term;
}
