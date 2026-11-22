// Loads the data the workflow status is calculated from (Team 4 / Team 5 collections).
// Everything is looked up lazily through mongoose.models, so Team 2's code keeps working
// even before those teams register their models. A missing model simply means "no data".
//
// >>> If a teammate's model/field names differ, change them ONLY in the SOURCES table below. <<<

import mongoose from 'mongoose';

export const SOURCES = {
  schedule:    { model: 'Schedule',          studentField: 'student' }, // Team 4
  // completedByField: the student who completed someone else's swap (req 37)
  swapRequest: { model: 'SwapRequest',       studentField: 'student', completedByField: 'completedBy' }, // Team 4 (Sprint 2)
  slotChange:  { model: 'SlotChangeRequest', studentField: 'student' }, // Team 5 (Sprint 2)
  extraHours:  { model: 'ExtraHoursRequest', studentField: 'student' }, // Team 5 (Sprint 2)
};

// Fetch the most recently updated record per student for one source.
// fieldKey names the SOURCES entry that holds the student's id (studentField by default).
async function latestPerStudent(sourceKey, studentIds, extraFilter = {}, fieldKey = 'studentField') {
  const { model, [fieldKey]: studentField } = SOURCES[sourceKey];
  const Model = mongoose.models[model];
  const result = new Map();
  if (!Model || !studentField) return result;

  const docs = await Model.find({ [studentField]: { $in: studentIds }, ...extraFilter })
    .sort({ updatedAt: -1 })
    .lean();

  for (const doc of docs) {
    const key = String(doc[studentField]);
    if (!result.has(key)) result.set(key, doc); // first = newest
  }
  return result;
}

const timeOf = (date) => (date ? new Date(date).getTime() : 0);

// The swap request a student's status comes from. Req 37: when B completes A's request, the request
// stays A's (student = A, completedBy = B), and B's own open request is closed in the same step.
// Both students changed groups, so B also shows Swap Completed, unless B created a new request of
// their own after that swap. own: B's latest own request; completed: the latest swap B completed.
export function pickSwapRequest(own, completed) {
  if (!completed) return own || null;
  if (!own) return completed;
  return timeOf(own.createdAt) > timeOf(completed.completedAt ?? completed.updatedAt) ? own : completed;
}

// One query per source for the whole page of students (no per-student queries).
export async function loadWorkflowContext(studentIds) {
  const [schedules, swaps, swapsCompletedBy, slotChanges, extraHours] = await Promise.all([
    latestPerStudent('schedule', studentIds),
    latestPerStudent('swapRequest', studentIds),
    latestPerStudent('swapRequest', studentIds, { status: 'Completed' }, 'completedByField'),
    latestPerStudent('slotChange', studentIds, { status: 'Pending' }),
    latestPerStudent('extraHours', studentIds),
  ]);

  const contextByStudent = new Map();
  for (const id of studentIds) {
    const key = String(id);
    contextByStudent.set(key, {
      schedule: schedules.get(key) || null,
      swapRequest: pickSwapRequest(swaps.get(key), swapsCompletedBy.get(key)),
      pendingSlotChange: slotChanges.get(key) || null,
      extraHours: extraHours.get(key) || null,
    });
  }
  return contextByStudent;
}
