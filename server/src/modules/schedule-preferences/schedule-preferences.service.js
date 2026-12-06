// Service: all business logic; the only file that uses the model
import SchedulePreference from './schedule-preferences.model.js';
import { findUserById, findStudents } from '../users/users.service.js';
import { getTermById, assertBeforeDeadline } from '../academicTerms/academicTerms.service.js';
import { isBeforeDeadline } from '../academicTerms/academicTerms.rules.js';
import { listTemplates } from '../schedules/schedules.service.js';
import { AppError } from '../../core/errors/AppError.js';
// Sprint 3: an advisor on sick leave may still view (never act for) the students covered for them
import { isOnLeaveAdvisorOf } from '../advisor-leaves/advisor-leaves.rules.js';
import {
  DISCLAIMER,
  NO_PREFERENCES_MESSAGE,
  isAdvisingStudent,
  isCurrentTerm,
  canViewStudentPreferences,
  describePreference,
  findPreferenceConflicts,
  findUnknownGroups,
  publishedGroups,
  normalizeSections,
  sectionsFromLegacy,
  SECTION_KEYS,
} from './schedule-preferences.rules.js';

// isOpen: preferences can be submitted now (the current term, before its advising deadline)
function toTermSummary(term) {
  const isCurrent = isCurrentTerm(term);
  return {
    id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    advisingDeadline: term.advisingDeadline,
    isCurrent,
    isOpen: isCurrent && isBeforeDeadline(term, 'advising'),
  };
}

// --- Groups (Team 4) ----------------------------------------------------------

// The published tutorial groups of the student's major and semester in the term
async function findGroups(student, term) {
  const { lectureGroups } = await listTemplates({
    termId: term._id,
    major: student.major,
    semester: student.currentSemester,
  });
  return publishedGroups(lectureGroups);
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

// availableGroups: the groups the student may prefer, shown next to the preferred-groups list
function toResponse(doc, term, availableGroups) {
  return {
    term: toTermSummary(term),
    preferences: toPreferences(doc),
    availableGroups,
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
    assignedAdvisor: advisor ? { fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
  };
}

// --- Req 57: view my preferences for a term ---------------------------------

export async function getMyPreferences(user, termId) {
  const student = await loadAdvisingStudent(user);
  const term = await getTermById(termId);
  const doc = await SchedulePreference.findOne({ student: student._id, term: term._id }).lean();
  return toResponse(doc, term, await findGroups(student, term));
}

// --- Req 57: submit or update my preferences before the advising deadline ---

export async function submitMyPreferences(user, termId, { sections, note }) {
  const student = await loadAdvisingStudent(user);
  // Team 3's check: 404 for an unknown term, 403 once its advising deadline has passed
  const term = await assertBeforeDeadline(termId, 'advising');
  if (!isCurrentTerm(term)) {
    throw new AppError(403, `Preferences can only be submitted for the current term, not ${term.season} ${term.academicYear}`);
  }

  const conflicts = findPreferenceConflicts(sections);
  if (conflicts.length) throw new AppError(400, conflicts.join('; '));

  const groups = await findGroups(student, term);
  if (sections.preferredGroups.length) {
    const unknown = findUnknownGroups(sections.preferredGroups, groups.map((item) => item.group));
    if (unknown.length) {
      throw new AppError(
        400,
        `Group ${unknown.join(', ')} is not a group of ${student.major} semester ${student.currentSemester} ` +
          `in ${term.season} ${term.academicYear}`
      );
    }
  }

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
  return toResponse(doc, term, groups);
}

// --- Req 58: an Advisor / Coordinator views a student's preferences ---------
// The preferences panel shown while creating or updating a draft schedule (req 62 reuses it)

export async function getStudentPreferences(user, studentId, termId) {
  // Advisor comes populated; a deactivated student is not found, as in reqs 50-56
  const [student] = await findStudents({ studentId, isActive: true });
  if (!student) throw new AppError(404, `Student ${studentId} not found`);
  if (!canViewStudentPreferences(user, student) && !isOnLeaveAdvisorOf(user, student)) {
    throw new AppError(403, "You are not allowed to view this student's scheduling preferences");
  }

  const term = await getTermById(termId);
  const doc = await SchedulePreference.findOne({ student: student._id, term: term._id }).lean();
  return {
    student: toStudentSummary(student),
    term: toTermSummary(term),
    preferences: toPreferences(doc),
    message: doc ? null : NO_PREFERENCES_MESSAGE,
    disclaimer: DISCLAIMER,
  };
}
