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
} from './courseOfferings.validation.js';
import * as controller from './courseOfferings.controller.js';

const router = Router();

// Req 22: Administrator creates a course offering and its lecture, tutorial and lab slots
// Order matters: logged in (401) -> administrator (403) -> valid body (400) -> controller
router.post('/', auth, requireRole('administrator'), validate(createOfferingSchema), controller.createOffering);

// Req 23: Administrator views the course offerings of an academic term (summary list)
router.get('/', auth, requireRole('administrator'), validate(listOfferingsQuerySchema, 'query'), controller.listOfferings);

// Req 23: Administrator views one offering with all of its details and slots
router.get('/:id', auth, requireRole('administrator'), validate(offeringIdSchema, 'params'), controller.getOffering);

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
