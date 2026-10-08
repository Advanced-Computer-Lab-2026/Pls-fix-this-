// Controller: reads the request, calls the service, sends the response
// No business rules and no database calls here.
// Express 5 forwards errors thrown in async handlers to the error handler, so no try/catch.
import * as service from './courseOfferings.service.js';

// POST /api/course-offerings
export async function createOffering(req, res) {
  const { offering, warnings } = await service.createOffering(req.body, req.user.id);
  res.status(201).json({ offering, warnings });
}

// GET /api/course-offerings/:id
export async function getOffering(req, res) {
  const offering = await service.getOfferingDetails(req.params.id);
  res.json({ offering });
}
