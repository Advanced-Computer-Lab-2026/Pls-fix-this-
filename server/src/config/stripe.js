// Stripe (the card gateway, sandbox only). Env values are read on use, after dotenv has loaded.
// The secret key and the webhook secret must never reach the frontend, git, or the logs.
import Stripe from 'stripe';
import { AppError } from '../core/errors/AppError.js';

// Pinned, so a Stripe account upgrade cannot change the shape of what the API returns
const API_VERSION = '2026-11-18.endive';

// Amounts are in piasters, Stripe's smallest unit for EGP, so they need no conversion
export const STRIPE_CURRENCY = 'egp';

let client = null;
let testClient = null;

// The one Stripe client. Card payments answer 503 while the key is missing, and live keys are
// refused: this project only ever talks to the sandbox.
export function getStripe() {
  if (testClient) return testClient;
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new AppError(503, 'Card payments are not configured on this server');
  if (!key.startsWith('sk_test_')) throw new AppError(503, 'Only Stripe sandbox (sk_test_) keys are allowed');
  client = new Stripe(key, { apiVersion: API_VERSION, appInfo: { name: 'Advisely' } });
  return client;
}

// Checks that a webhook really came from Stripe and returns its event. Needs only the webhook
// secret (no API call), so it works the same with the test client.
export function constructWebhookEvent(rawBody, signature) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new AppError(503, 'The Stripe webhook is not configured on this server');
  return Stripe.webhooks.constructEvent(rawBody, signature ?? '', secret);
}

// Tests swap in a fake client that records calls instead of reaching Stripe; null restores the real one
export function setStripeForTests(fake) {
  testClient = fake;
}
