// Service: loads data, applies the rules, throws errors
import mongoose from 'mongoose';
import { blocksUnpublish } from './publishing.rules.js';
import { findSchedulesUsingSlots } from '../schedules/schedules.service.js';
import { AppError, NotFoundError, ConflictError } from '../../core/errors/AppError.js';

// req 27 — publish or unpublish one course offering
// (offeringId is already checked to be a valid id by validate() in the route)
export async function setOfferingStatus(offeringId, status) {
  // TODO: Team 3 has no Offering/Slot module yet; replace the two mongoose.model calls below
  // with their service functions when it exists (and confirm the Slot field: offering vs courseOffering)

  // 1. find the offering (Team 3's CourseOffering)
  const offering = await mongoose.model('CourseOffering').findById(offeringId);
  if (!offering) throw new NotFoundError('Course offering not found');

  // 2. nothing to do if it already has this status
  if (offering.status === status) return offering;  //new status same as current, nth changes

  // 3. the offering's lecture, tutorial and lab slots (Team 3's Slot)
  const slotIds = await mongoose.model('Slot').distinct('_id', { offering: offeringId });

  // 4. publishing: an offering with no slots cannot be scheduled
  if (status === 'Published' && slotIds.length === 0) {
    throw new AppError(400, 'Cannot publish an offering with no slots');
  }

  // 5. unpublishing: blocked while any schedule still uses one of its slots
  if (status === 'Draft') {
    const schedules = await findSchedulesUsingSlots(slotIds);
    const blocking = schedules.filter(blocksUnpublish);
    if (blocking.length > 0) {
      throw new ConflictError(`Cannot unpublish: ${blocking.length} schedule(s) use this offering`);
    }
  }

  // 6. save the new status
  offering.status = status;
  await offering.save();
  return offering;
}
