// Controller: reads the request, calls the service, sends the response
import * as service from './publishing.service.js';

// Req 27
export const setOfferingStatus = async (req, res, next) => {
  try {
    const offering = await service.setOfferingStatus(req.params.offeringId, req.body.status);
    res.json({ offering });
  } catch (err) {
    next(err);
  }
};
