// The Stripe client (sandbox only). Card payments go through Stripe in test mode: the server creates
// PaymentIntents and refunds with the secret key, and trusts a payment only from a signed webhook.
import Stripe from 'stripe';
import { AppError } from '../core/errors/AppError.js';

// What stripe@23 ships with; pinned so a library upgrade cannot change the API under us
const API_VERSION = '2026-11-18.endive';
// Amounts are piasters, which is Stripe's smallest EGP unit
export const STRIPE_CURRENCY = 'egp';

let client = null;
let testClient = null;

// Created on first use, so a server without Stripe keys still starts (card payments then answer 503)
export function getStripe() {
  if (testClient) return testClient;
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new AppError(503, 'Card payments are not configured on this server');
  if (!key.startsWith('sk_test_')) throw new AppError(503, 'Only Stripe sandbox (sk_test_) keys are allowed');
  client = new Stripe(key, { apiVersion: API_VERSION, appInfo: { name: 'Advisely' } });
  return client;
}

// Verifies the webhook signature against the RAW body; needs only the webhook secret
export function constructWebhookEvent(rawBody, signature) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new AppError(503, 'The Stripe webhook is not configured on this server');
  return Stripe.webhooks.constructEvent(rawBody, signature ?? '', secret);
}

// Tests swap in a fake client (tests/helpers/stripeFake.js); null puts the real one back
export function setStripeForTests(fake) {
  testClient = fake;
}
