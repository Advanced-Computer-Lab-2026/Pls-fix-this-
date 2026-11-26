// Routes: URL + middleware chain, calls the controller
// No logic here, only which checks run before which controller.
import { Router } from 'express';
import { validate } from '../../core/middleware/validate.js';
// auth: must be logged in (sets req.user); requireRole: req.user.role must match
import { auth, requireRole } from '../../core/middleware/auth.js';
import {
  createOfferingSchema,
  listOfferingsQuerySchema,
  offeringIdSchema,
  slotParamsSchema,
  addSlotSchema,
  slotOptionsQuerySchema,
  proposedHoursQuerySchema,
  reduceMeetingsSchema,
  updateSlotSchema,
  updateOfferingSchema, termSlotsQuerySchema, groupStructureQuerySchema,
  semesterGroupsQuerySchema, addGroupSchema, removeGroupSchema } from './courseOfferings.validation.js';
// Req 24
import { duplicateOfferingsSchema } from './courseOfferings.validation.js';
// One course for several semesters at once
import { createMultiSemesterSchema } from './courseOfferings.validation.js';
import * as controller from './courseOfferings.controller.js';

const router = Router();

// Req 22: Administrator creates a course offering and its lecture, tutorial and lab slots
// Order matters: logged in (401) -> administrator (403) -> valid body (400) -> controller
router.post('/', auth, requireRole('administrator'), validate(createOfferingSchema), controller.createOffering);

// Req 23: Administrator views the course offerings of an academic term (summary list)
router.get('/', auth, requireRole('administrator'), validate(listOfferingsQuerySchema, 'query'), controller.listOfferings);

// Reqs 22 and 25: every instructor, for the instructor pickers when creating or updating an offering.
// Must stay above '/:id', or Express would read "instructors" as an offering id.
router.get('/instructors', auth, requireRole('administrator'), controller.listInstructors);

// Req 24: Administrator copies a previous term's offerings into a target term, as unpublished drafts
router.post('/duplicate', auth, requireRole('administrator'), validate(duplicateOfferingsSchema), controller.duplicateOfferings);

// Administrator creates one course for several semesters at once (DMET 502 for DMET 5 and CSEN 7):
// one offering per semester, saved together
router.post('/multi-semester', auth, requireRole('administrator'), validate(createMultiSemesterSchema), controller.createMultiSemesterOfferings);

// Req 22: every slot the term already has (time, room, instructor), so the New offering form can show
// room and instructor clashes while the slots are planned (the server still checks on create).
// Must stay above '/:id'.
router.get('/term-slots', auth, requireRole('administrator'), validate(termSlotsQuerySchema, 'query'), controller.listTermSlots);

// Req 22: a semester's groups, per major (every core course of a major has the same ones). All above '/:id'.
// What each major must have for a new offering, and the course that set it
router.get('/group-structure', auth, requireRole('administrator'), validate(groupStructureQuerySchema, 'query'), controller.getGroupStructure);
// The courses a new tutorial group goes into
router.get('/semester-groups', auth, requireRole('administrator'), validate(semesterGroupsQuerySchema, 'query'), controller.getSemesterGroups);
// Add one tutorial group to every core course of the semester at once (all or nothing)
router.post('/add-group', auth, requireRole('administrator'), validate(addGroupSchema), controller.addGroupToSemester);
// Remove one tutorial group from every course of the semester at once (all or nothing)
router.post('/remove-group', auth, requireRole('administrator'), validate(removeGroupSchema), controller.removeGroupFromSemester);

// Req 23: Administrator views one offering with all of its details and slots
router.get('/:id', auth, requireRole('administrator'), validate(offeringIdSchema, 'params'), controller.getOffering);

// Adjusting an offering to its course's hours (Administrator): what each group needs, remove the
// extra meetings automatically, list the safe times for a new meeting, add a meeting
const admin = [auth, requireRole('administrator')];
router.get('/:id/changes-needed', ...admin, validate(offeringIdSchema, 'params'), validate(proposedHoursQuerySchema, 'query'), controller.getChangesNeeded);
router.get('/:id/missing-groups', ...admin, validate(offeringIdSchema, 'params'), controller.getMissingGroups);
router.post('/:id/reduce-meetings', ...admin, validate(offeringIdSchema, 'params'), validate(proposedHoursQuerySchema, 'query'), validate(reduceMeetingsSchema), controller.reduceMeetings);
router.get('/:id/slot-options', ...admin, validate(offeringIdSchema, 'params'), validate(slotOptionsQuerySchema, 'query'), controller.getSlotOptions);
router.post('/:id/slots', ...admin, validate(offeringIdSchema, 'params'), validate(proposedHoursQuerySchema, 'query'), validate(addSlotSchema), controller.addSlot);

// Req 25: Administrator updates an offering (instructors, eligible groups) or one of its slots
// (day / time, room, instructor, capacity, lecture group)
router.patch('/:id', ...admin, validate(offeringIdSchema, 'params'), validate(updateOfferingSchema), controller.updateOffering);
router.patch('/:id/slots/:slotId', ...admin, validate(slotParamsSchema, 'params'), validate(updateSlotSchema), controller.updateSlot);

// Req 26: Administrator deletes an offering, or one of its slots
// Blocked while students are assigned, and when it would leave the offering missing a required part
router.delete('/:id', auth, requireRole('administrator'), validate(offeringIdSchema, 'params'), controller.deleteOffering);
router.delete(
  '/:id/slots/:slotId',
  auth,
  requireRole('administrator'),
  validate(slotParamsSchema, 'params'),
  controller.deleteSlot
);

export default router;
