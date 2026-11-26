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

// GET /api/course-offerings/instructors
// GET /api/course-offerings/group-structure?termId=&semester=&majors=&courseCode=
export async function getGroupStructure(req, res) {
  res.json(await service.getGroupStructure(req.query));
}

// GET /api/course-offerings/semester-groups?termId=&major=&semester=
export async function getSemesterGroups(req, res) {
  res.json(await service.getSemesterGroups(req.query));
}

// POST /api/course-offerings/add-group
export async function addGroupToSemester(req, res) {
  res.status(201).json(await service.addGroupToSemester(req.body));
}

// POST /api/course-offerings/remove-group
export async function removeGroupFromSemester(req, res) {
  res.json(await service.removeGroupFromSemester(req.body));
}

// GET /api/course-offerings/term-slots?termId=...
export async function listTermSlots(req, res) {
  res.json({ slots: await service.listTermSlots(req.query.termId) });
}

export async function listInstructors(req, res) {
  res.json({ instructors: await service.listInstructors() });
}

// DELETE /api/course-offerings/:id
export async function deleteOffering(req, res) {
  res.json(await service.deleteOffering(req.params.id));
}

// DELETE /api/course-offerings/:id/slots/:slotId
export async function deleteSlot(req, res) {
  res.json(await service.deleteSlot(req.params.id, req.params.slotId));
}

// GET /api/course-offerings/:id/changes-needed
export async function getChangesNeeded(req, res) {
  // ?lectureHours=&tutorialHours=&labHours= : check against hours the course is about to get
  res.json(await service.getChangesNeeded(req.params.id, service.proposedHours(req.query)));
}

// GET /api/course-offerings/:id/missing-groups
export async function getMissingGroups(req, res) {
  res.json(await service.getMissingGroups(req.params.id));
}

// POST /api/course-offerings/:id/reduce-meetings
export async function reduceMeetings(req, res) {
  res.json(await service.reduceMeetings(req.params.id, req.body, service.proposedHours(req.query)));
}

// GET /api/course-offerings/:id/slot-options?type=...&groupNumber=...
export async function getSlotOptions(req, res) {
  res.json(await service.getSlotOptions(req.params.id, req.query));
}

// POST /api/course-offerings/:id/slots
export async function addSlot(req, res) {
  const { offering, warnings } = await service.addSlot(req.params.id, req.body, service.proposedHours(req.query));
  res.status(201).json({ offering, warnings });
}

// PATCH /api/course-offerings/:id/slots/:slotId
export async function updateSlot(req, res) {
  const { offering, warnings } = await service.updateSlot(req.params.id, req.params.slotId, req.body);
  res.json({ offering, warnings });
}

// PATCH /api/course-offerings/:id
export async function updateOffering(req, res) {
  const { offering, warnings } = await service.updateOffering(req.params.id, req.body);
  res.json({ offering, warnings });
}

// GET /api/course-offerings/:id
export async function getOffering(req, res) {
  const offering = await service.getOfferingDetails(req.params.id);
  res.json({ offering });
}

// POST /api/course-offerings/duplicate (req 24): 201 when copies were saved, 200 for a dry run
export async function duplicateOfferings(req, res) {
  const result = await service.duplicateOfferings(req.body, req.user.id);
  res.status(result.dryRun ? 200 : 201).json(result);
}

// POST /api/course-offerings/multi-semester: one course for several semesters, one offering each
export async function createMultiSemesterOfferings(req, res) {
  const { offerings, warnings } = await service.createMultiSemesterOfferings(req.body, req.user.id);
  res.status(201).json({ offerings, warnings });
}
