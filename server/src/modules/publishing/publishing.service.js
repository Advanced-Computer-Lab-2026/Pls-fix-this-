// Service: loads data, applies the rules, throws errors
import mongoose from 'mongoose';
import { blocksUnpublish } from './publishing.rules.js';

// Error with an HTTP status — app.js's error handler reads err.status
const httpError = (status, message) => Object.assign(new Error(message), { status });

// req 27 — publish or unpublish one course offering
export async function setOfferingStatus(offeringId, status) {
  // 0. reject bad ids instead of crashing with a 500
  if (!mongoose.isValidObjectId(offeringId)) throw httpError(400, 'Invalid offering id');

  // 1. find the offering (Team 3's CourseOffering)
  const offering = await mongoose.model('CourseOffering').findById(offeringId);
  if (!offering) throw httpError(404, 'Course offering not found');

  // 2. nothing to do if it already has this status
  if (offering.status === status) return offering;  //new status same as current, nth changes

  // 3. the offering's lecture, tutorial and lab slots (Team 3's Slot)
  const slotIds = await mongoose.model('Slot').distinct('_id', { offering: offeringId });

  // 4. publishing: an offering with no slots cannot be scheduled
  if (status === 'Published' && slotIds.length === 0) {
    throw httpError(400, 'Cannot publish an offering with no slots');
  }

  // 5. unpublishing: blocked while any schedule still uses one of its slots
  if (status === 'Draft') {
    const scheduleIds = await mongoose.model('ScheduleSlot').distinct('scheduleId', { slotId: { $in: slotIds } });
    const schedules = await mongoose.model('Schedule')
      .find({ _id: { $in: scheduleIds } })
      .select('status')
      .lean();
    const blocking = schedules.filter(blocksUnpublish);
    if (blocking.length > 0) {
      throw httpError(409, `Cannot unpublish: ${blocking.length} schedule(s) use this offering`);
    }
  }

  // 6. save the new status
  offering.status = status;
  await offering.save();
  return offering;
}
