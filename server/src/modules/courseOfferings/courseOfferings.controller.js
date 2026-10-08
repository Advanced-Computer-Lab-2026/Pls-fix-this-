// Controller: reads the request, calls the service, sends the response
// No business rules and no database calls here.
// Express 5 forwards errors thrown in async handlers to the error handler, so no try/catch.
import * as service from './courseOfferings.service.js';

// POST /api/course-offerings
export async function createOffering(req, res) {
  const { offering, warnings } = await service.createOffering(req.body, req.user.id);
  res.status(201).json({ offering, warnings });
}

// GET /api/course-offerings?termId=...&status=...
export async function listOfferings(req, res) {
  const { term, offerings } = await service.listOfferingsForTerm(req.query.termId, { status: req.query.status });
  res.json({ term, offerings });
}

// DELETE /api/course-offerings/:id
export async function deleteOffering(req, res) {
  res.json(await service.deleteOffering(req.params.id));
}

// DELETE /api/course-offerings/:id/slots/:slotId
export async function deleteSlot(req, res) {
  res.json(await service.deleteSlot(req.params.id, req.params.slotId));
}

// GET /api/course-offerings/:id
export async function getOffering(req, res) {
  const offering = await service.getOfferingDetails(req.params.id);
  res.json({ offering });
}
