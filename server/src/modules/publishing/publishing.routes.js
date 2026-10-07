import { Router } from 'express';
import { setOfferingStatus } from './publishing.controller.js';
import { setOfferingStatusSchema } from './publishing.validation.js';

const router = Router();

// Temporary stand-in until core/middleware has validate
const validate = (schema) => (req, res, next) => {
  const { value, error } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
  if (error) return res.status(400).json({ message: error.details.map((d) => d.message).join(', ') });
  req.body = value;
  next();
};

// Req 27 (Admin)
// TODO: add auth, requireRole('Administrator') when the auth team's middleware is merged
router.patch('/offerings/:offeringId/status', validate(setOfferingStatusSchema), setOfferingStatus);


//patch with auth and requireRole('Administrator') when the auth team's middleware is merged
// router.patch('/offerings/:offeringId/status', auth, requireRole('Administrator'), validate(setOfferingStatusSchema), setOfferingStatus);


export default router;