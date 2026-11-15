// How a slot is written in lists and dialogs. Pure.

// "Tutorial 3 · Sun 10:00–11:30 · C7.203", or a note when the slot was deleted since
export function slotText(slot) {
  if (!slot) return '—';
  if (slot.removed) return 'Slot no longer exists';
  return [`${slot.type} ${slot.groupNumber}`, `${slot.day} ${slot.startTime}–${slot.endTime}`, slot.room].filter(Boolean).join(' · ');
}
