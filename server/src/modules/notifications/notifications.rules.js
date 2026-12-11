// Rules: the notification event types (shared contract, owned by Team 1) and who each one is for.
// Pure functions only.

// Req 117: every student event, and the kinds of student (studentType) it is relevant to. A student
// only receives an event meant for their type, and each module only sends it about the student's
// own request or schedule.
export const STUDENT_NOTIFICATION_TYPES = Object.freeze({
  // Group-based schedule swaps (reqs 35-37): only normal students swap groups
  swap_opened: ['normal'],
  swap_completed: ['normal'],
  // Advising schedule review (req 80) and slot-change decisions (reqs 43-48)
  schedule_ready_for_review: ['advising'],
  slot_change_decision: ['advising'],
  // Schedule processing (normal: assigned to a group, req 30; advising: req 81) and reopening (req 82)
  schedule_processed: ['normal', 'advising'],
  schedule_reopened: ['normal', 'advising'],
  // Extra hours (req 87) and their settlement (reqs 91, 92, 93, 102)
  extra_hours_decision: ['advising'],
  payment_succeeded: ['advising'],
  payment_failed: ['advising'],
  deferred_charge_created: ['advising'],
  refund_issued: ['advising'],
  deferred_charge_cancelled: ['advising'],
  // Graduation plans (req 113) and exit exams (req 109)
  graduation_plan_decision: ['advising'],
  exit_exam_decision: ['advising'],
  // Sprint 3: a temporary advisor while the student's advisor is on sick leave, and their return
  advisor_cover_started: ['advising'],
  advisor_cover_ended: ['advising'],
});

// Anything not sent through the typed student path (staff notifications, reminders)
export const GENERAL_NOTIFICATION_TYPE = 'general';

// Advisor chat: new messages in a conversation (for the student or the advisor), one per conversation
export const MESSAGE_NOTIFICATION_TYPE = 'message';

export const NOTIFICATION_TYPES = Object.freeze([
  GENERAL_NOTIFICATION_TYPE,
  MESSAGE_NOTIFICATION_TYPE,
  ...Object.keys(STUDENT_NOTIFICATION_TYPES),
]);

export const isStudentNotificationType = (type) => Object.hasOwn(STUDENT_NOTIFICATION_TYPES, type);

// Is this event meant for this account? Only students, and only of a type the event lists.
// account: { role, studentType }
export function isRelevantForStudent(type, account) {
  if (!isStudentNotificationType(type) || account?.role !== 'student') return false;
  return STUDENT_NOTIFICATION_TYPES[type].includes(account.studentType);
}
