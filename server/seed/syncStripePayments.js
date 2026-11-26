// Repairs card payments left Pending because Stripe's webhook never reached the server (for example
// the API ran without the Stripe CLI forwarding events). For every pending card payment it asks
// Stripe for the PaymentIntent and applies a final result through the same handler the webhook uses:
// succeeded -> paid (wallet credited or bill paid), declined -> failed. Anything still open at Stripe
// is left as it is. Safe to run again: an applied payment is no longer pending.
// Run from server/:  node seed/syncStripePayments.js
import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import Payment from '../src/modules/payments/payment.model.js';
import { getStripe } from '../src/config/stripe.js';
import { handleEvent } from '../src/modules/gateway/gateway.service.js';

try {
  await connectDB();
  const stripe = getStripe();
  const pending = await Payment.find({ method: 'gateway', status: 'pending', 'gateway.sessionId': { $exists: true, $ne: null } }).lean();
  console.log(`${pending.length} pending card payment(s)`);
  for (const payment of pending) {
    const intent = await stripe.paymentIntents.retrieve(payment.gateway.sessionId);
    let result = `left pending (Stripe: ${intent.status})`;
    if (intent.status === 'succeeded') {
      await handleEvent({ type: 'payment_intent.succeeded', data: { object: intent } });
      result = 'paid';
    } else if (intent.status === 'requires_payment_method' && intent.last_payment_error) {
      await handleEvent({ type: 'payment_intent.payment_failed', data: { object: intent } });
      result = 'failed (declined)';
    }
    const now = await Payment.findById(payment._id).select('status').lean();
    console.log(`  ${payment.reference} ${payment.purpose} ${payment.amount / 100} EGP: ${result} -> ${now.status}`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
