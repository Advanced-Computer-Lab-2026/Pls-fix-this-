// Rules: the pending-work dashboard (req 122). Plain input in, answer out; no database, no HTTP.
// Statuses come from Team 2's Sprint 1 workflow-status calculator, so they are always derived from
// what was actually done and can never be typed in by an Advisor.
import {
  STUDENT_TYPES, NORMAL_STATUS, ADVISING_STATUS, BLOCKING_STEP,
} from '../student_list/constants/workflowStatus.js';

// Requests waiting on a staff decision, in a fixed order (the same keys as Team 5's advising list)
export const REQUEST_TYPES = {
  slot_change: 'Slot-change request',
  mandatory_removal: 'Mandatory-course removal',
  extra_hours: 'Extra-hours request',
  exit_exam: 'Exit-exam request',
  graduation_plan: 'Graduation plan',
};
export const REQUEST_TYPE_KEYS = Object.keys(REQUEST_TYPES);

// Every status of each student type, in workflow order, so the dashboard shows each one (even at 0):
// normal students' open and completed swaps, and advising students' draft, review, change-request,
// approval, settlement and processing states
export const STATUSES_BY_TYPE = {
  [STUDENT_TYPES.NORMAL]: Object.values(NORMAL_STATUS),
  [STUDENT_TYPES.ADVISING]: Object.values(ADVISING_STATUS),
};
export const STUDENT_TYPE_KEYS = Object.keys(STATUSES_BY_TYPE);

// The request types waiting on a decision for one student.
//   context: the workflow context (pendingSlotChange, extraHours) plus pendingRemoval / pendingExitExam /
//   pendingGraduationPlan flags
export function pendingRequestTypes(context = {}) {
  const pending = {
    slot_change: Boolean(context.pendingSlotChange),
    mandatory_removal: Boolean(context.pendingRemoval),
    extra_hours: context.extraHours?.decision === 'Pending',
    exit_exam: Boolean(context.pendingExitExam),
    graduation_plan: Boolean(context.pendingGraduationPlan),
  };
  return REQUEST_TYPE_KEYS.filter((type) => pending[type]);
}

const countBy = (rows, key) => {
  const counts = new Map();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return counts;
};

// [{ status, blockingStep, count }] for every status of the type, workflow order
function statusCounts(rows, studentType) {
  const counts = countBy(rows, (r) => r.workflowStatus);
  return STATUSES_BY_TYPE[studentType].map((status) => ({
    status, blockingStep: BLOCKING_STEP[status], count: counts.get(status) ?? 0,
  }));
}

const advisorKey = (advisor) => (advisor ? String(advisor.id) : 'none');

// Req 122: the three groupings. rows are the students as the dashboard lists them:
// [{ studentType, workflowStatus, pendingRequestTypes, advisor: { id, fullName, gucEmail } | null }]
export function buildDashboard(rows) {
  const byStudentType = STUDENT_TYPE_KEYS.map((studentType) => {
    const ofType = rows.filter((r) => r.studentType === studentType);
    return {
      studentType,
      total: ofType.length,
      withPendingRequests: ofType.filter((r) => r.pendingRequestTypes.length).length,
      statuses: statusCounts(ofType, studentType),
    };
  });

  const byRequestType = REQUEST_TYPE_KEYS.map((type) => ({
    type,
    label: REQUEST_TYPES[type],
    count: rows.filter((r) => r.pendingRequestTypes.includes(type)).length,
  }));

  // Advising students by their Advisor (normal students have none); unassigned ones last
  const advising = rows.filter((r) => r.studentType === STUDENT_TYPES.ADVISING);
  const groups = new Map();
  for (const row of advising) {
    const key = advisorKey(row.advisor);
    if (!groups.has(key)) groups.set(key, { advisor: row.advisor ?? null, rows: [] });
    groups.get(key).rows.push(row);
  }
  const byAdvisor = [...groups.values()]
    .sort((a, b) => (!a.advisor) - (!b.advisor) || String(a.advisor?.fullName).localeCompare(String(b.advisor?.fullName)))
    .map(({ advisor, rows: own }) => ({
      advisor,
      total: own.length,
      withPendingRequests: own.filter((r) => r.pendingRequestTypes.length).length,
      pendingRequests: REQUEST_TYPE_KEYS.map((type) => ({
        type, count: own.filter((r) => r.pendingRequestTypes.includes(type)).length,
      })).filter((p) => p.count),
      statuses: statusCounts(own, STUDENT_TYPES.ADVISING).filter((s) => s.count),
    }));

  return {
    summary: {
      totalStudents: rows.length,
      withPendingRequests: rows.filter((r) => r.pendingRequestTypes.length).length,
      pendingRequests: byRequestType.reduce((sum, t) => sum + t.count, 0),
    },
    byStudentType,
    byRequestType,
    byAdvisor,
  };
}

// The student list under the groups: narrowed by the chosen group, then one page.
//   filters: { studentType, status, requestType, advisor ('none' = unassigned), pendingOnly }
export function filterRows(rows, { studentType, status, requestType, advisor, pendingOnly } = {}) {
  return rows.filter((r) =>
    (!studentType || r.studentType === studentType) &&
    (!status || r.workflowStatus === status) &&
    (!requestType || r.pendingRequestTypes.includes(requestType)) &&
    (!advisor || advisorKey(r.advisor) === String(advisor)) &&
    (!pendingOnly || r.pendingRequestTypes.length > 0));
}
