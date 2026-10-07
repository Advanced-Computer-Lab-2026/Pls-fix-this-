// Service: all business logic; the only file that uses the model
import SchedulePreference, { getAcademicTermModel } from './schedule-preferences.model.js';
import { findUserById, findStudents } from '../users/users.service.js';
import { AppError } from '../../core/errors/AppError.js';
import {
  DISCLAIMER,
  NO_PREFERENCES_MESSAGE,
  isAdvisingStudent,
  isBeforeAdvisingDeadline,
  canViewStudentPreferences,
  describePreference,
  findPreferenceConflicts,
  normalizeSections,
  sectionsFromLegacy,
  SECTION_KEYS,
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

// Each section sorted by priority (1 = most important inside that section), with labels.
// Documents saved in the old single-list format are converted on the fly.
function toPreferences(doc) {
  if (!doc) return null;
  const sections = Array.isArray(doc.preferences) ? sectionsFromLegacy(doc.preferences) : normalizeSections(doc);
  const labelled = Object.fromEntries(
    SECTION_KEYS.map((key) => [key, sections[key].map((item) => ({ ...item, label: describePreference(key, item) }))])
  );
  return {
    studentId: doc.studentId,
    ...labelled,
    note: doc.note,
    version: doc.version,
    submittedAt: doc.submittedAt,
    updatedAt: doc.updatedAt,
  };
}

function toResponse(doc, term) {
  return {
    term: toTermSummary(term),
    preferences: toPreferences(doc),
    disclaimer: DISCLAIMER,
  };
}

function toStudentSummary(student) {
  const advisor = student.advisorId;
  return {
    studentId: student.studentId,
    fullName: student.fullName,
    gucEmail: student.gucEmail,
    major: student.major,
    currentSemester: student.currentSemester,
    academicStanding: student.academicStanding,
    advisor: advisor ? { id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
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

export async function submitMyPreferences(user, termId, { sections, note }) {
  const student = await loadAdvisingStudent(user);
  const term = await findTerm(termId);
  if (!isBeforeAdvisingDeadline(term)) {
    throw new AppError(403, `The advising deadline for ${term.season} ${term.academicYear} has passed`);
  }

  const conflicts = findPreferenceConflicts(sections);
  if (conflicts.length) throw new AppError(400, conflicts.join('; '));

  // Upsert: the first submission creates the document, later ones replace every section.
  // $unset drops the old single-list format if this document still had it.
  const doc = await SchedulePreference.findOneAndUpdate(
    { student: student._id, term: term._id },
    {
      $set: { studentId: student.studentId, ...sections, note },
      $unset: { preferences: 1 },
      $inc: { version: 1 },
    },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: false, lean: true }
  );
  return toResponse(doc, term);
}

// --- Req 58: an Advisor / Coordinator views a student's preferences ---------
// The preferences panel shown while creating or updating a draft schedule (req 62 reuses it)

export async function getStudentPreferences(user, studentId, termId) {
  const [student] = await findStudents({ studentId }); // advisor comes populated
  if (!student) throw new AppError(404, `Student ${studentId} not found`);
  if (!canViewStudentPreferences(user, student)) {
    throw new AppError(403, "You are not allowed to view this student's scheduling preferences");
  }

  const term = await findTerm(termId);
  const doc = await SchedulePreference.findOne({ student: student._id, term: term._id }).lean();
  return {
    student: toStudentSummary(student),
    term: toTermSummary(term),
    preferences: toPreferences(doc),
    message: doc ? null : NO_PREFERENCES_MESSAGE,
    disclaimer: DISCLAIMER,
  };
}
