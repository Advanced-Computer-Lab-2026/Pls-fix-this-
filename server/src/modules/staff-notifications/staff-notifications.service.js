// Service: notifications for staff (Team 2). Other modules' services call these at their events.
// Req 119: the Advisor hears when they are assigned an advising student, and when an assigned
// student submits or withdraws a slot-change request.
//
// A notification must never undo the action that caused it, so these functions do not throw:
// a failure is logged and they return null. They return the notification when one is created.
import { findUserById } from '../users/users.service.js';
import { notifyUser } from '../notifications/notifications.service.js';
import { advisorAssignedNotification, slotChangeNotification } from './staff-notifications.rules.js';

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