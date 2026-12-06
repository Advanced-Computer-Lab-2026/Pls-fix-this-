// Service: the Coordinator's pending-work dashboard (req 122). Every active student with their
// workflow status and blocking step (Team 2's Sprint 1 calculator) and the requests waiting on a
// decision, grouped by student type, request type and Advisor.
import mongoose from 'mongoose';
import { findStudents } from '../users/users.service.js';
import { loadWorkflowContext } from '../student_list/services/workflowContext.service.js';
import { calculateWorkflowStatus, calculateLastUpdate } from '../student_list/services/workflowStatus.service.js';
import { pendingRequestTypes, buildDashboard, filterRows } from './dashboard.rules.js';

const DEFAULT_PAGE_SIZE = 20;

// Pending requests the workflow context does not already load. Like the workflow context, the models
// are looked up by name, so the dashboard works before those modules are merged (missing = none).
// >>> If a team's model or field names change, change them ONLY here. <<<
export const PENDING_SOURCES = {
  pendingRemoval:        { model: 'MandatoryRemovalRequest', filter: { status: 'Pending' } },   // Team 5 (req 64)
  pendingExitExam:       { model: 'ExitExamRequest',         filter: { decision: 'Pending' } }, // Team 2 (req 108)
  pendingGraduationPlan: { model: 'GraduationPlan',          filter: { status: 'Submitted' } }, // Team 5 (req 107)
};

// The ids of the students with a pending request of one kind
async function studentsWithPending({ model, filter }, studentIds) {
  const Model = mongoose.models[model];
  if (!Model) return new Set();
  const ids = await Model.distinct('student', { ...filter, student: { $in: studentIds } });
  return new Set(ids.map(String));
}

const advisorOf = (student) => {
  const advisor = student.advisorId;
  return advisor?._id ? { id: advisor._id, fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null;
};

// One row per active student (or per student of `filter`)
async function loadRows(filter = { isActive: true }) {
  const students = await findStudents(filter);
  const ids = students.map((s) => s._id);
  const [contexts, ...pendingSets] = await Promise.all([
    loadWorkflowContext(ids),
    ...Object.values(PENDING_SOURCES).map((source) => studentsWithPending(source, ids)),
  ]);
  const flags = Object.keys(PENDING_SOURCES);

  return students.map((student) => {
    const key = String(student._id);
    const context = { ...contexts.get(key) };
    flags.forEach((flag, i) => { context[flag] = pendingSets[i].has(key); });
    const { status, blockingStep } = calculateWorkflowStatus(student, context);
    return {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      studentType: student.studentType,
      advisor: advisorOf(student),
      workflowStatus: status,
      blockingStep,
      pendingRequestTypes: pendingRequestTypes(context),
      lastUpdate: calculateLastUpdate(student, context),
    };
  });
}

// GET /api/dashboard: the groups, and one page of the students in the chosen group.
// page and limit are converted here: in Express 5 the validated query does not reach the controller.
export async function getDashboard({ page, limit, pendingOnly, ...filters } = {}) {
  const pageNumber = Number(page) || 1;
  const pageSize = Number(limit) || DEFAULT_PAGE_SIZE;
  const rows = await loadRows();

  const chosen = filterRows(rows, { ...filters, pendingOnly: pendingOnly === true || pendingOnly === 'true' });
  // Students waiting on someone come first, then the longest-unchanged
  chosen.sort((a, b) =>
    b.pendingRequestTypes.length - a.pendingRequestTypes.length ||
    new Date(a.lastUpdate ?? 0) - new Date(b.lastUpdate ?? 0) ||
    String(a.studentId).localeCompare(String(b.studentId)));

  return {
    ...buildDashboard(rows),
    students: chosen.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
    pagination: { page: pageNumber, limit: pageSize, total: chosen.length, totalPages: Math.ceil(chosen.length / pageSize) },
  };
}

// Sprint 3 (sick-leave handover report): the same row as the dashboard, for some students only:
// workflow status, blocking step and the requests waiting on a decision. → Map of id -> row
export async function getStudentsWork(studentIds) {
  const rows = await loadRows({ _id: { $in: studentIds } });
  return new Map(rows.map((row) => [String(row.id), row]));
}
