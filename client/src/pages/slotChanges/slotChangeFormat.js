// Shared by the slot-change requests list (reqs 43-45) and one request's page (req 46)

export const STATUS_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Withdrawn: 'neutral' };

// "Tutorial 3 · Sun 10:00-11:30 · C7.203", or a note when the slot was deleted since
export function slotText(slot) {
  if (!slot) return '—';
  if (slot.removed) return 'Slot no longer exists';
  return `${slot.type} ${slot.groupNumber} · ${slot.day} ${slot.startTime}-${slot.endTime} · ${slot.room}`;
}
