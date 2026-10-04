// Service: all business logic; the only file that uses the model
import SchedulePreference, { getAcademicTermModel } from './schedule-preferences.model.js';
import { findUserById } from '../users/users.service.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  DISCLAIMER,
  isAdvisingStudent,
  isBeforeAdvisingDeadline,
  findPreferenceConflicts,
} from './schedule-preferences.rules.js';

// --- Academic terms (Team 3) ------------------------------------------------
// Uses Team 3's AcademicTerm model, or a stand-in until it is merged. Once it is,
// this can call academicTerms.service's getTermById / assertBeforeDeadline instead.
async function findTerm(termId) {
  const term = await getAcademicTermModel().findById(termId).lean();
  if (!term) throw new AppError(404, 'Academic term not found');
  return term;
}

function toTermSummary(term) {
  return {
    id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    advisingDeadline: term.advisingDeadline,
    isOpen: isBeforeAdvisingDeadline(term),
  };
}

// req.user only carries id and role, so load the account to check the student type
async function loadAdvisingStudent(user) {
  const student = await findUserById(user.id);
  if (!isAdvisingStudent(student)) {
    throw new AppError(403, 'Only advising students can manage scheduling preferences');
  }
  return student;
}

function toResponse(doc, term) {
  return {
    term: toTermSummary(term),
    preferences: doc
      ? {
          studentId: doc.studentId,
          // Priority 1 is the most important
          items: doc.preferences.map((p, i) => ({ priority: i + 1, ...p })),
          note: doc.note,
          version: doc.version,
          submittedAt: doc.submittedAt,
          updatedAt: doc.updatedAt,
        }
      : null,
    disclaimer: DISCLAIMER,
  };
}

// --- Req 57: view my preferences for a term ---------------------------------

export async function getMyPreferences(user, termId) {
  const student = await loadAdvisingStudent(user);
  const term = await findTerm(termId);
  const doc = await SchedulePreference.findOne({ student: student._id, term: term._id }).lean();
  return toResponse(doc, term);
}

// --- Req 57: submit or update my preferences before the advising deadline ---

export async function submitMyPreferences(user, termId, { preferences, note }) {
  const student = await loadAdvisingStudent(user);
  const term = await findTerm(termId);
  if (!isBeforeAdvisingDeadline(term)) {
    throw new AppError(403, `The advising deadline for ${term.season} ${term.academicYear} has passed`);
  }

  const conflicts = findPreferenceConflicts(preferences);
  if (conflicts.length) throw new AppError(400, conflicts.join('; '));

  // Upsert: the first submission creates the document, later ones replace it
  const doc = await SchedulePreference.findOneAndUpdate(
    { student: student._id, term: term._id },
    {
      $set: { studentId: student.studentId, preferences, note },
      $inc: { version: 1 },
    },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: false, lean: true }
  );
  return toResponse(doc, term);
}
