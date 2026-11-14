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