// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './gateway.controller.js';
import { auth } from '../../core/middleware/auth.js';
import { requireRole } from '../../core/middleware/requireRole.js';
import { validate } from '../../core/middleware/validate.js';
import { checkoutParamSchema, createCheckoutSchema } from './gateway.validation.js';

const router = Router();

router.use(auth, requireRole('student'));

// GET /api/gateway/cards — the Stripe test cards saved to the student's account
router.get('/cards', controller.listSavedCards);

// POST /api/gateway/checkouts — open a checkout (a pending payment and its Stripe PaymentIntent)
router.post('/checkouts', validate(createCheckoutSchema), controller.createCheckout);

// GET /api/gateway/checkouts/:reference — the checkout as it is now; the card page polls it until
// Stripe's webhook has applied the payment
router.get('/checkouts/:reference', validate(checkoutParamSchema, 'params'), controller.getCheckout);

// POST /api/gateway/checkouts/:reference/cancel — the student left without paying
router.post('/checkouts/:reference/cancel', validate(checkoutParamSchema, 'params'), controller.cancelCheckout);

export default router;

// POST /api/gateway/webhook — Stripe's events. No auth: Stripe signs every event, and the signature
// is checked against the raw body, so app.js mounts this before express.json().
export const webhookRouter = Router();
webhookRouter.post('/', controller.handleWebhook);
