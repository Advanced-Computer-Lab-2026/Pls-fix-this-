// Service: loads data, applies the rules, throws errors
// Publishing owns no collection: every read and write goes through another module's service
import { blocksUnpublish } from './publishing.rules.js';
import * as offeringsService from '../courseOfferings/courseOfferings.service.js';
import { findSchedulesUsingSlots } from '../schedules/schedules.service.js';
import { AppError, ConflictError } from '../../core/errors/AppError.js';

// req 27 — publish or unpublish one course offering
// (offeringId is already checked to be a valid id by validate() in the route)
export async function setOfferingStatus(offeringId, status, userId) {
  // 1. find the offering (404 if missing)
  const offering = await offeringsService.getOfferingById(offeringId);

  // 2. nothing to do if it already has this status
  if (offering.status === status) return offering;

  // 3. the offering's lecture, tutorial and lab slots
  const slotIds = await offeringsService.getSlotIdsByOffering(offeringId);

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

  // 6. save the new status (also records who published it and when)
  return offeringsService.setOfferingStatus(offeringId, status, userId);
}
