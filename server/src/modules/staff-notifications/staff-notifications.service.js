// Service: notifications for staff (Team 2). Other modules' services call these at their events.
// Req 119: the Advisor hears when they are assigned an advising student, and when an assigned
// student submits or withdraws a slot-change request.
// Req 120: every active Coordinator hears when a graduation plan is submitted, or when an exit-exam,
// mandatory-course removal, extra-hours or financial-reversal request needs their action.
//
// A notification must never undo the action that caused it, so these functions do not throw:
// a failure is logged and they return null. They return the notification(s) when created.
import { findUserById, findActiveCoordinators } from '../users/users.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { advisorAssignedNotification, slotChangeNotification, coordinatorNotification } from './staff-notifications.rules.js';

const idOf = (value) => value?._id ?? value;

async function safely(label, send) {
  try {
    return await send();
  } catch (err) {
    console.error(`Staff notification (${label}) failed: ${err.message}`);
    return null;
  }
}

// Req 119: called by the advisors module after an advising student is assigned to an Advisor.
//   advisorId: the new Advisor's user id; student: { fullName, studentId } (or the student's user id)
export function notifyAdvisorAssigned(advisorId, student) {
  return safely('advisor assigned', async () => {
    if (!advisorId) return null;
    const details = student?.fullName || student?.studentId ? student : await findUserById(idOf(student));
    return notifyUser(idOf(advisorId), advisorAssignedNotification(details));
  });
}

// The student's current Advisor gets the notification; nothing is sent if the student has none
function notifySlotChange(event, { studentId, courseCode, componentType }) {
  return safely(`slot change ${event}`, async () => {
    const student = await findUserById(idOf(studentId));
    const advisorId = idOf(student?.advisorId);
    if (!advisorId) return null;
    return notifyUser(advisorId, slotChangeNotification(event, student, { courseCode, componentType }));
  });
}

// Req 119, for Team 4's slot-changes service (req 40, after the request is saved):
//   studentId: the student's user id (_id); courseCode e.g. 'CSEN 401'; componentType e.g. 'Tutorial'
export const notifySlotChangeSubmitted = (details) => notifySlotChange('submitted', details);

// Req 119, for Team 4's slot-changes service (req 42, after the request is withdrawn); same input
export const notifySlotChangeWithdrawn = (details) => notifySlotChange('withdrawn', details);
// --- Req 120: Coordinators -----------------------------------------------------------------------
// Every function takes { studentId, ...details }: studentId is the student's user id (_id).
// Each active Coordinator gets one notification; the result is the list created ([] when none).

function notifyCoordinators(event, { studentId, ...details }) {
  return safely(event, async () => {
    const student = studentId ? await findUserById(idOf(studentId)) : null;
    const notification = coordinatorNotification(event, student, details);
    const coordinators = await findActiveCoordinators();
    return Promise.all(coordinators.map((coordinator) => notifyUser(coordinator._id, notification)));
  });
}

// Team 5, graduation plans (req 107, after the plan is submitted): { studentId, advisorName }
export const notifyGraduationPlanSubmitted = (details) => notifyCoordinators('graduation_plan_submitted', details);

// Team 2, exit exams (req 108, after the request is saved): { studentId, courseCode }
export const notifyExitExamRequested = (details) => notifyCoordinators('exit_exam_requested', details);

// Team 5, mandatory-course removals (req 64, after the request is saved): { studentId, courseCode }
export const notifyMandatoryRemovalRequested = (details) => notifyCoordinators('mandatory_removal_requested', details);

// Team 2, extra hours (req 83, after the request is saved): { studentId, requestedHours }
export const notifyExtraHoursRequested = (details) => notifyCoordinators('extra_hours_requested', details);

// Team 1, financial reversals (req 102, when a cancelled request leaves a charge to reverse):
//   { studentId, kind: 'refund' | 'deferred_cancellation', amount (EGP) }
export const notifyFinancialReversalRequested = (details) => notifyCoordinators('financial_reversal_requested', details);