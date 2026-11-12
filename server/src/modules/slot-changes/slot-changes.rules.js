// Rules: pure business functions with no database access (slot-change requests, reqs 40-42)

// Team 2's workflow status reads 'Pending' (student_list workflowContext.service.js)
export const SLOT_CHANGE_STATUSES = ['Pending', 'Approved', 'Rejected', 'Withdrawn'];

// What part of a course the request is about: the type of the slot being changed (Team 3's slot types)
export const COMPONENT_TYPES = ['Lecture', 'Tutorial', 'Lab'];

// Longest preference note a student may write
export const MAX_NOTE_LENGTH = 500;

// req 40 — why this student can't request a change of this slot now; [] when they can.
// facts: { slotInSchedule, alreadyPending } (the advising deadline is checked by Team 3's helper)
export function slotChangeBlockers(schedule, facts = {}) {
  // Wrong kind of schedule or wrong status: the other checks don't matter, so this is the only reason
  if (schedule.studentType !== 'advising') {
    return ['Only advising students can request slot changes'];
  }
  if (schedule.status !== 'Ready for Student Review') {
    return [`Slot changes can only be requested while your schedule is Ready for Student Review; it is ${schedule.status}`];
  }

  const reasons = [];
  if (!facts.slotInSchedule) {
    reasons.push('This slot is not in your schedule');
  }
  if (facts.alreadyPending) {
    reasons.push('You already have a pending request for this slot; wait for the answer or withdraw it');
  }
  return reasons;
}

// req 42 — only a pending request can be withdrawn (approved, rejected or withdrawn ones cannot)
export const canWithdrawSlotChange = (request) => request.status === 'Pending';

// req 43 — a Coordinator sees every advising student's request; an Advisor only the requests of the
// advising students assigned to them
export const seesAllSlotChanges = (role) => role === 'coordinator';
