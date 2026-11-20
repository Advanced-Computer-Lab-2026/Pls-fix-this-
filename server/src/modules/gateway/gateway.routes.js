// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './gateway.controller.js';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import { checkoutParamSchema, createCheckoutSchema, completeCheckoutSchema } from './gateway.validation.js';

const router = Router();

router.use(auth, requireRole('student'));

// GET /api/gateway/cards — the cards saved to the student's account (all but the security code)
router.get('/cards', controller.listSavedCards);

// POST /api/gateway/checkouts — open a checkout (a pending payment)
router.post('/checkouts', validate(createCheckoutSchema), controller.createCheckout);

// POST /api/gateway/checkouts/:reference/complete — pay with a card; the bank checks it
router.post(
  '/checkouts/:reference/complete',
  validate(checkoutParamSchema, 'params'),
  validate(completeCheckoutSchema),
  controller.completeCheckout
);

// POST /api/gateway/checkouts/:reference/cancel — the student left without paying
router.post('/checkouts/:reference/cancel', validate(checkoutParamSchema, 'params'), controller.cancelCheckout);

export default router;
