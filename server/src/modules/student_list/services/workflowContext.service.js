// Loads the data the workflow status is calculated from (Team 4 / Team 5 collections).
// Everything is looked up lazily through mongoose.models, so Team 2's code keeps working
// even before those teams register their models. A missing model simply means "no data".
//
// >>> If a teammate's model/field names differ, change them ONLY in the SOURCES table below. <<<

import mongoose from 'mongoose';

export const SOURCES = {
  schedule:    { model: 'Schedule',          studentField: 'student' }, // Team 4
  swapRequest: { model: 'SwapRequest',       studentField: 'student' }, // Team 4 (Sprint 2)
  slotChange:  { model: 'SlotChangeRequest', studentField: 'student' }, // Team 5 (Sprint 2)
  extraHours:  { model: 'ExtraHoursRequest', studentField: 'student' }, // Team 5 (Sprint 2)
};

// Fetch the most recently updated record per student for one source.
async function latestPerStudent(sourceKey, studentIds, extraFilter = {}) {
  const { model, studentField } = SOURCES[sourceKey];
  const Model = mongoose.models[model];
  const result = new Map();
  if (!Model) return result;

  const docs = await Model.find({ [studentField]: { $in: studentIds }, ...extraFilter })
    .sort({ updatedAt: -1 })
    .lean();

  for (const doc of docs) {
    const key = String(doc[studentField]);
    if (!result.has(key)) result.set(key, doc); // first = newest
  }
  return result;
}

// One query per source for the whole page of students (no per-student queries).
export async function loadWorkflowContext(studentIds) {
  const [schedules, swaps, slotChanges, extraHours] = await Promise.all([
    latestPerStudent('schedule', studentIds),
    latestPerStudent('swapRequest', studentIds),
    latestPerStudent('slotChange', studentIds, { status: 'Pending' }),
    latestPerStudent('extraHours', studentIds),
  ]);

  const contextByStudent = new Map();
  for (const id of studentIds) {
    const key = String(id);
    contextByStudent.set(key, {
      schedule: schedules.get(key) || null,
      swapRequest: swaps.get(key) || null,
      pendingSlotChange: slotChanges.get(key) || null,
      extraHours: extraHours.get(key) || null,
    });
  }
  return contextByStudent;
}
