// Controller: reads the request, calls the service, sends the response
import * as service from './publishing.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';

// Req 27
export const setOfferingStatus = asyncHandler(async (req, res) => {
  const offering = await service.setOfferingStatus(req.params.offeringId, req.body.status, req.user.id);
  res.json({ offering });
});
