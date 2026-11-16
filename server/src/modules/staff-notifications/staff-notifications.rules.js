// Rules: the staff notifications' wording (Team 2, req 119). Plain input in, answer out.

// How a student is named in a staff notification, e.g. "Omar Ali (58-1001)"
export function studentLabel(student) {
  if (!student) return 'A student';
  const name = student.fullName?.trim();
  if (name && student.studentId) return `${name} (${student.studentId})`;
  return name || student.studentId || 'A student';
}

// "the CSEN 401 tutorial", "a CSEN 401 slot", or "a slot"
function slotLabel(courseCode, componentType) {
  if (courseCode && componentType) return `the ${courseCode} ${componentType.toLowerCase()}`;
  if (courseCode) return `a ${courseCode} slot`;
  return 'a slot';
}

// Req 119: an Advisor is assigned an advising student
export function advisorAssignedNotification(student) {
  return {
    title: 'New advising student assigned',
    message: `${studentLabel(student)} has been assigned to you as an advising student.`,
  };
}

// Req 119: an assigned student submits or withdraws a slot-change request.
// event: 'submitted' | 'withdrawn'
export const SLOT_CHANGE_EVENTS = ['submitted', 'withdrawn'];

export function slotChangeNotification(event, student, { courseCode, componentType } = {}) {
  const who = studentLabel(student);
  const slot = slotLabel(courseCode, componentType);
  if (event === 'submitted') {
    return {
      title: 'Slot-change request submitted',
      message: `${who} submitted a slot-change request for ${slot}. It is waiting for your response.`,
    };
  }
  if (event === 'withdrawn') {
    return {
      title: 'Slot-change request withdrawn',
      message: `${who} withdrew their slot-change request for ${slot}. No response is needed.`,
    };
  }
  throw new Error(`Unknown slot-change event: ${event}`);
}
// --- Req 120: Coordinators hear about work that needs their action ------------------------------

const hours = (n) => `${n} credit hour${n === 1 ? '' : 's'}`;
const egp = (amount) => `EGP ${Number(amount).toLocaleString('en-US')}`;

// event -> details -> { title, message }. student is { fullName, studentId }.
const COORDINATOR_MESSAGES = {
  graduation_plan_submitted: (who, { advisorName }) => ({
    title: 'Graduation plan submitted',
    message: `${advisorName ?? 'An Advisor'} submitted a graduation plan for ${who}. It is waiting for your decision.`,
  }),
  exit_exam_requested: (who, { courseCode }) => ({
    title: 'Exit-exam request awaiting decision',
    message: `An exit exam was requested for ${who}${courseCode ? ` in ${courseCode}` : ''}. It is waiting for your decision.`,
  }),
  mandatory_removal_requested: (who, { courseCode }) => ({
    title: 'Mandatory-course removal awaiting decision',
    message: `The removal of ${courseCode ?? 'a mandatory course'} was requested for ${who}. It is waiting for your decision.`,
  }),
  extra_hours_requested: (who, { requestedHours }) => ({
    title: 'Extra-hours request awaiting decision',
    message: `${requestedHours ? hours(requestedHours) : 'Extra credit hours'} ${requestedHours === 1 ? 'was' : 'were'} requested for ${who}. The request is waiting for your decision.`,
  }),
  financial_reversal_requested: (who, { kind, amount }) => ({
    title: 'Financial reversal needs action',
    message: kind === 'deferred_cancellation'
      ? `The unpaid deferred charge${amount ? ` of ${egp(amount)}` : ''} of ${who} must be cancelled.`
      : `A refund${amount ? ` of ${egp(amount)}` : ''} to ${who} must be processed.`,
  }),
};

export const COORDINATOR_EVENTS = Object.keys(COORDINATOR_MESSAGES);

export function coordinatorNotification(event, student, details = {}) {
  const build = COORDINATOR_MESSAGES[event];
  if (!build) throw new Error(`Unknown coordinator event: ${event}`);
  return build(studentLabel(student), details);
}