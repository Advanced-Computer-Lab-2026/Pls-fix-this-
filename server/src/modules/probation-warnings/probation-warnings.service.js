// Service: the probation warning email (req 118). A scheduled job (and a staff "run now" action)
// checks every active advising student's academic record; a student whose last two semesters were
// both on probation gets one warning email at their GUC email.
import ProbationWarning from './probation-warnings.model.js';
import { findStudents } from '../users/users.service.js';
import { getRecordEntries } from '../academic-records/academic-records.service.js';
import { sendNotificationEmail } from '../../shared/services/email.service.js';
import { escapeRegex } from '../../core/utils/escapeRegex.js';
import { semesterStandings, warningDue, probationWarningEmail } from './probation-warnings.rules.js';

const DEFAULT_PAGE_SIZE = 20;

// One student: works out the warning due (if any), records it, then sends it.
// The record is saved first so two overlapping runs cannot both send it (unique student + streak);
// if the email fails, the record is removed again and the next run retries.
async function warnStudent(student, warnedStreaks) {
  const due = warningDue(semesterStandings(await getRecordEntries(student._id)), warnedStreaks);
  if (!due) return { status: 'none' };

  let warning;
  try {
    warning = await ProbationWarning.create({
      student: student._id,
      studentId: student.studentId,
      sentTo: student.gucEmail,
      streakStart: due.streakStart,
      semesters: due.semesters,
      gpa: due.gpa,
    });
  } catch (err) {
    if (err.code === 11000) return { status: 'none' }; // another run is warning this student right now
    throw err;
  }

  try {
    const emailId = await sendNotificationEmail({
      to: student.gucEmail,
      ...probationWarningEmail({ fullName: student.fullName, semesters: due.semesters, gpa: due.gpa }),
      tags: [{ name: 'category', value: 'probation_warning' }],
      idempotencyKey: `probation-warning-${student._id}-${due.streakStart}`.replace(/[^\w-]/g, '-'),
    });
    await ProbationWarning.updateOne({ _id: warning._id }, { emailId });
    return { status: 'sent', semesters: due.semesters };
  } catch (err) {
    await ProbationWarning.deleteOne({ _id: warning._id });
    return { status: 'failed', error: err.message };
  }
}

// Req 118: checks every active advising student and sends the warnings that are due.
// Returns a summary: { checked, sent: [{ studentId, semesters }], failed: [{ studentId, error }] }.
export async function runProbationWarnings() {
  const students = await findStudents({ studentType: 'advising', isActive: true });
  const warned = await ProbationWarning.find({ student: { $in: students.map((s) => s._id) } })
    .select('student streakStart')
    .lean();
  const streaksOf = new Map();
  for (const w of warned) streaksOf.set(String(w.student), [...(streaksOf.get(String(w.student)) ?? []), w.streakStart]);

  const summary = { checked: students.length, sent: [], failed: [] };
  // One at a time: a run is small, and it keeps the email provider's rate limit happy
  for (const student of students) {
    try {
      const result = await warnStudent(student, streaksOf.get(String(student._id)) ?? []);
      if (result.status === 'sent') summary.sent.push({ studentId: student.studentId, semesters: result.semesters });
      if (result.status === 'failed') summary.failed.push({ studentId: student.studentId, error: result.error });
    } catch (err) {
      // One student's problem must not stop the others
      summary.failed.push({ studentId: student.studentId, error: err.message });
    }
  }
  return summary;
}

// The scheduled job: same as running it by hand, with a line in the server log
export async function probationWarningJob() {
  const { checked, sent, failed } = await runProbationWarnings();
  console.log(`Probation warnings: checked ${checked} advising students, sent ${sent.length}, failed ${failed.length}`);
  for (const f of failed) console.error(`Probation warning for ${f.studentId} failed: ${f.error}`);
}

// The warnings sent so far, newest first (Coordinator / Administrator); ?studentId= is a partial match
export async function listWarnings({ studentId, page, limit } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const term = typeof studentId === 'string' ? studentId.trim() : '';
  const filter = term ? { studentId: new RegExp(escapeRegex(term), 'i') } : {};

  const [warnings, total] = await Promise.all([
    ProbationWarning.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((pageNumber - 1) * pageSize)
      .limit(pageSize)
      .populate('student', 'fullName')
      .lean(),
    ProbationWarning.countDocuments(filter),
  ]);

  return {
    rows: warnings.map((w) => ({
      id: w._id,
      studentId: w.studentId,
      fullName: w.student?.fullName ?? null,
      sentTo: w.sentTo,
      semesters: w.semesters,
      gpa: w.gpa,
      sentAt: w.createdAt,
    })),
    pagination: { page: pageNumber, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}
