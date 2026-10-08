import { Router } from 'express';
import { setOfferingStatus } from './publishing.controller.js';
import { offeringIdParamSchema, setOfferingStatusSchema } from './publishing.validation.js';
import { auth, requireRole } from '../../core/middleware/auth.js';
import { validate } from '../../core/middleware/validate.js';

const router = Router();

// Req 27 (Admin)
router.patch('/offerings/:offeringId/status', auth, requireRole('administrator'), validate(offeringIdParamSchema, 'params'), validate(setOfferingStatusSchema), setOfferingStatus);

export default router;
