// Test helper: a fake Stripe client for the card gateway, and signed webhook deliveries.
//
// The fake only replaces Stripe's API (PaymentIntents and refunds), recording every call. Webhooks
// are signed with Stripe's own generateTestHeaderString and checked by the real constructEvent, so
// signature verification is never mocked.
//
//   const stripe = installStripeFake();               // before the first request
//   const { checkout } = (await openCheckout(...)).body;
//   await deliver('payment_intent.succeeded', stripe.succeed(checkout.sessionId));
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import { setStripeForTests } from '../../src/config/stripe.js';
import { api } from './authFixtures.js';

export const WEBHOOK_SECRET = 'whsec_test_suite_only';
export const WEBHOOK = '/api/gateway/webhook';

// Stripe's messages for its test cards (what the decline webhook and the retry show)
export const DECLINES = {
  insufficient_funds: 'Your card has insufficient funds.',
  expired_card: 'Your card has expired.',
  card_declined: 'Your card was declined.',
};

const stripeError = (message, code) => Object.assign(new Error(message), { type: 'StripeInvalidRequestError', code });

export function createStripeFake() {
  const intents = new Map();
  const byKey = new Map();
  const calls = { create: [], retrieve: [], cancel: [], refunds: [] };
  const refundedIntents = new Map();
  let sequence = 0;
  let nextCreateError = null;

  const find = (id) => {
    const intent = intents.get(id);
    if (!intent) throw stripeError(`No such payment_intent: '${id}'`, 'resource_missing');
    return intent;
  };
  // What Stripe would send: a copy, so later changes in the fake do not reach a sent event
  const snapshot = (intent) => structuredClone(intent);

  return {
    calls,
    intents,
    refundedIntents,

    paymentIntents: {
      async create(params, options = {}) {
        calls.create.push({ params, options });
        if (nextCreateError) {
          const error = nextCreateError;
          nextCreateError = null;
          throw error;
        }
        // An idempotency key sent again gets the same intent, as on Stripe
        if (options.idempotencyKey && byKey.has(options.idempotencyKey)) return snapshot(byKey.get(options.idempotencyKey));
        sequence += 1;
        const id = `pi_fake_${String(sequence).padStart(6, '0')}`;
        const intent = {
          id,
          object: 'payment_intent',
          amount: params.amount,
          currency: params.currency,
          description: params.description,
          metadata: params.metadata,
          status: 'requires_payment_method',
          client_secret: `${id}_secret_fake`,
          last_payment_error: null,
        };
        intents.set(id, intent);
        if (options.idempotencyKey) byKey.set(options.idempotencyKey, intent);
        return snapshot(intent);
      },
      async retrieve(id) {
        calls.retrieve.push(id);
        return snapshot(find(id));
      },
      async cancel(id) {
        calls.cancel.push(id);
        const intent = find(id);
        if (intent.status === 'succeeded') throw stripeError('This PaymentIntent has already succeeded', 'payment_intent_unexpected_state');
        intent.status = 'canceled';
        return snapshot(intent);
      },
    },

    refunds: {
      async create(params, options = {}) {
        calls.refunds.push({ params, options });
        const intent = find(params.payment_intent);
        if (!refundedIntents.has(intent.id)) refundedIntents.set(intent.id, { id: `re_fake_${intent.id}`, amount: intent.amount });
        return refundedIntents.get(intent.id);
      },
    },

    // ----- what the test does in Stripe's place -----

    // The next paymentIntents.create throws this Stripe error
    failNextCreate(message, code) {
      nextCreateError = stripeError(message, code);
    },
    // The browser confirmed the intent and Stripe charged the card → the intent to send
    succeed(id, changes = {}) {
      const intent = find(id);
      Object.assign(intent, { status: 'succeeded', last_payment_error: null }, changes);
      return snapshot(intent);
    },
    // Stripe declined the card → the intent to send
    decline(id, code = 'card_declined') {
      const intent = find(id);
      Object.assign(intent, {
        status: 'requires_payment_method',
        last_payment_error: { type: 'card_error', code, decline_code: code, message: DECLINES[code] ?? DECLINES.card_declined },
      });
      return snapshot(intent);
    },
  };
}

// Installs a new fake (and the suite's webhook secret) for the gateway to use → the fake
export function installStripeFake() {
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  const fake = createStripeFake();
  setStripeForTests(fake);
  return fake;
}

export function removeStripeFake() {
  setStripeForTests(null);
}

let eventSequence = 0;

// A Stripe event body for an intent, and its Stripe-Signature header
export function signedEvent(type, intent, { secret = WEBHOOK_SECRET, id } = {}) {
  eventSequence += 1;
  const payload = JSON.stringify({
    id: id ?? `evt_fake_${eventSequence}`,
    object: 'event',
    type,
    data: { object: intent },
  });
  return { payload, signature: Stripe.webhooks.generateTestHeaderString({ payload, secret }) };
}

// Sends a raw body to the webhook as Stripe does
export function postWebhook(payload, signature) {
  const req = api().post(WEBHOOK).set('Content-Type', 'application/json');
  if (signature !== undefined) req.set('Stripe-Signature', signature);
  return req.send(payload);
}

// Delivers one signed event and expects Stripe's 200 { received: true }
export async function deliver(type, intent, options) {
  const { payload, signature } = signedEvent(type, intent, options);
  const res = await postWebhook(payload, signature);
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(res.body, { received: true });
  return res;
}

// A checkout paid on Stripe and applied by the webhook
export function payCheckout(fake, checkout) {
  return deliver('payment_intent.succeeded', fake.succeed(checkout.sessionId));
}

// A checkout declined on Stripe and applied by the webhook
export function declineCheckout(fake, checkout, code) {
  return deliver('payment_intent.payment_failed', fake.decline(checkout.sessionId, code));
}
