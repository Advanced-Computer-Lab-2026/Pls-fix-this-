// Test helper: a fake Stripe client that records calls instead of reaching Stripe, and webhooks signed
// exactly as Stripe signs them (the real SDK computes the signature, so verification is not mocked).
//
//   const stripe = installFakeStripe();               before the tests
//   const res = await sendWebhook('payment_intent.succeeded', succeeded(stripe, sessionId));
//   uninstallFakeStripe();                            after them
import Stripe from 'stripe';
import { setStripeForTests } from '../../src/config/stripe.js';
import { api } from './authFixtures.js';

export const WEBHOOK_SECRET = 'whsec_advisely_test_only';
export const WEBHOOK = '/api/gateway/webhook';

let sequence = 0;
const nextId = (prefix) => `${prefix}_test_${Date.now().toString(36)}${(sequence += 1)}`;

// What Stripe's test payment methods look like once saved
const TEST_CARDS = {
  pm_card_visa: { brand: 'visa', last4: '4242' },
  pm_card_mastercard: { brand: 'mastercard', last4: '4444' },
  pm_card_amex: { brand: 'amex', last4: '8431' },
  pm_card_authenticationRequired: { brand: 'visa', last4: '3184' },
  pm_card_chargeCustomerFail: { brand: 'visa', last4: '0341' },
};

export function installFakeStripe() {
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  const fake = {
    intents: new Map(),
    createCalls: [],
    cancelled: [],
    refunded: [],
    // Set to an error to make the next paymentIntents.create throw it
    failNextCreate: null,
    paymentIntents: {
      async create(params, options) {
        fake.createCalls.push({ params, options });
        if (fake.failNextCreate) {
          const error = fake.failNextCreate;
          fake.failNextCreate = null;
          throw error;
        }
        const id = nextId('pi');
        const intent = {
          id,
          object: 'payment_intent',
          amount: params.amount,
          currency: params.currency,
          metadata: params.metadata,
          status: 'requires_payment_method',
          client_secret: `${id}_secret_fake`,
        };
        fake.intents.set(id, intent);
        return intent;
      },
      async cancel(id) {
        fake.cancelled.push(id);
        return { ...fake.intents.get(id), status: 'canceled' };
      },
    },
    // Stripe customers and their saved cards, keyed by customer id
    customers: {
      saved: new Map(),
      byKey: new Map(),
      async create(params, options) {
        const key = options?.idempotencyKey;
        if (key && fake.customers.byKey.has(key)) return fake.customers.byKey.get(key);
        const customer = { id: nextId('cus'), object: 'customer', ...params };
        fake.customers.saved.set(customer.id, []);
        if (key) fake.customers.byKey.set(key, customer);
        return customer;
      },
      async listPaymentMethods(customerId) {
        return { data: [...(fake.customers.saved.get(customerId) ?? [])].reverse() };
      },
    },
    paymentMethods: {
      byKey: new Map(),
      async attach(token, { customer }, options) {
        const key = options?.idempotencyKey;
        if (key && fake.paymentMethods.byKey.has(key)) return fake.paymentMethods.byKey.get(key);
        const card = TEST_CARDS[token] ?? { brand: 'visa', last4: '4242' };
        const pm = {
          id: nextId('pm'),
          object: 'payment_method',
          type: 'card',
          created: (sequence += 1),
          customer,
          card: { ...card, exp_month: 11, exp_year: 2099 },
          billing_details: { name: null },
          metadata: {},
        };
        fake.customers.saved.get(customer)?.push(pm);
        if (key) fake.paymentMethods.byKey.set(key, pm);
        return pm;
      },
      async update(id, params) {
        for (const list of fake.customers.saved.values()) {
          const pm = list.find((p) => p.id === id);
          if (pm) {
            Object.assign(pm.billing_details, params.billing_details);
            Object.assign(pm.metadata, params.metadata);
            return pm;
          }
        }
        throw Object.assign(new Error('No such PaymentMethod'), { type: 'StripeInvalidRequestError' });
      },
    },
    refunds: {
      async create(params, options) {
        fake.refunded.push({ params, options });
        return { id: nextId('re'), payment_intent: params.payment_intent, status: 'succeeded' };
      },
    },
  };
  setStripeForTests(fake);
  return fake;
}

export function uninstallFakeStripe() {
  setStripeForTests(null);
}

// The intent as Stripe reports it once the card was charged, or once it was declined
export const succeeded = (fake, intentId, overrides = {}) => ({
  ...fake.intents.get(intentId),
  status: 'succeeded',
  ...overrides,
});
export const declined = (fake, intentId, message = 'Your card was declined.') => ({
  ...fake.intents.get(intentId),
  status: 'requires_payment_method',
  last_payment_error: { code: 'card_declined', message },
});

// A Stripe event around an intent; pass the same event twice to simulate a redelivery
export const stripeEvent = (type, intent) => ({
  id: nextId('evt'),
  object: 'event',
  type,
  data: { object: intent },
});

// Posts an event to the webhook with a valid signature (or the one given)
export function sendWebhook(event, { signature } = {}) {
  const payload = JSON.stringify(event);
  const header = signature ?? Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return api().post(WEBHOOK).set('Content-Type', 'application/json').set('Stripe-Signature', header).send(payload);
}

// Shorthand: Stripe confirms the checkout with this reference was paid
export async function payCheckout(fake, checkout) {
  const res = await sendWebhook(stripeEvent('payment_intent.succeeded', succeeded(fake, checkout.sessionId)));
  if (res.status !== 200) throw new Error(`webhook answered ${res.status}: ${res.text}`);
  return res;
}
