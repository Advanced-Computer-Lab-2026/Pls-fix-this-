// Rules: pure business functions with no database access
//
// The card gateway is Stripe, in its sandbox (test mode: no real money moves). A checkout is a
// pending Payment plus a Stripe PaymentIntent for the same amount. The card is entered in Stripe's
// own fields, so card data never reaches this server, and only Stripe's signed webhook decides
// whether a checkout was paid.

export const GATEWAY_PROVIDER = 'stripe';

// What a checkout can pay for: a wallet top-up, or an extra-hours bill (req 91)
export const CHECKOUT_PURPOSES = ['wallet_top_up', 'extra_hours'];

// Amounts are whole piasters (1 EGP = 100 piasters), Stripe's smallest unit for EGP. Stripe refuses
// charges worth less than about USD 0.50, so the smallest top-up is EGP 50.
export const AMOUNT_LIMITS = {
  wallet_top_up: { min: 50_00, max: 20_000_00 },
};

const pounds = (piasters) => (piasters / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

// Why this amount cannot be charged, or null when it can
export function amountProblem(purpose, amount) {
  const limits = AMOUNT_LIMITS[purpose];
  if (!limits) return 'This kind of payment is not supported';
  if (!Number.isInteger(amount)) return 'The amount must be a whole number of piasters';
  if (amount < limits.min) return `The smallest amount is ${pounds(limits.min)} EGP`;
  if (amount > limits.max) return `The largest amount is ${pounds(limits.max)} EGP`;
  return null;
}

// Whether a PaymentIntent Stripe reports is really for this payment: same amount, same currency.
// Anything else is never credited, whatever its metadata says.
export function intentMatches(payment, intent) {
  return intent?.amount === payment.amount && String(intent?.currency).toLowerCase() === 'egp';
}

// Why Stripe could not charge the card, in words the student can act on
export function failureReasonOf(intent) {
  return intent?.last_payment_error?.message || 'The card was declined';
}

// The cards saved to a student's account the first time they open the card page: Stripe test
// payment methods, saved to the student's Stripe customer (Stripe only saves cards that pass its
// check, so there is no expired or empty card among them)
//   token: Stripe's test payment method   outcome: what paying with it does
export const STARTER_CARDS = [
  { slot: 1, token: 'pm_card_visa', outcome: 'approved' },
  { slot: 2, token: 'pm_card_mastercard', outcome: 'approved' },
  { slot: 3, token: 'pm_card_amex', outcome: 'approved' },
  { slot: 4, token: 'pm_card_authenticationRequired', outcome: '3d_secure' },
  { slot: 5, token: 'pm_card_chargeCustomerFail', outcome: 'declined' },
];

// The name as the bank prints it: letters only, upper case, at most 26 characters
export function holderNameOf(name) {
  const clean = String(name ?? '')
    .replace(/[^\p{L}\p{M} '.-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
    .slice(0, 26)
    .trim();
  return clean || 'CARD HOLDER';
}

// A card is good through the last day of its expiry month, so it has expired once that month is over
export function isCardExpired({ expMonth, expYear }, today) {
  return expYear * 12 + expMonth < today.year * 12 + today.month;
}

const twoDigits = (n) => String(n).padStart(2, '0');

// What the student is shown of a card saved on Stripe: never the number, only its last four digits
//   paymentMethod: a Stripe card payment method   today: { year, month }
export function publicSavedCard(paymentMethod, today) {
  const { card, billing_details: billing } = paymentMethod;
  return {
    id: paymentMethod.id,
    brand: card.brand === 'diners' ? 'dinersclub' : card.brand,
    last4: card.last4,
    holderName: billing?.name ?? 'CARD HOLDER',
    expMonth: twoDigits(card.exp_month),
    expYear: String(card.exp_year),
    expired: isCardExpired({ expMonth: card.exp_month, expYear: card.exp_year }, today),
  };
}

// Saved cards in the order they were saved (the starter cards by slot first)
export function savedCardOrder(a, b) {
  const slot = (pm) => Number(pm.metadata?.slot) || Number.MAX_SAFE_INTEGER;
  return slot(a) - slot(b) || a.created - b.created;
}

// Why a payment Stripe confirmed was refunded instead of applied, from the error that refused it
export function refundReasonOf(error) {
  return `Refunded: ${error?.message || 'the payment could no longer be applied'}`;
}

// What the client is shown of a payment attempt
export function publicCheckout(payment) {
  return {
    reference: payment.reference,
    purpose: payment.purpose,
    amount: payment.amount,
    currency: 'EGP',
    status: payment.status,
    attemptNo: payment.attemptNo,
    provider: payment.gateway?.provider ?? null,
    sessionId: payment.gateway?.sessionId ?? null,
    transactionRef: payment.gateway?.transactionRef ?? null,
    failureReason: payment.failureReason ?? null,
    paidAt: payment.paidAt ?? null,
    createdAt: payment.createdAt,
  };
}
