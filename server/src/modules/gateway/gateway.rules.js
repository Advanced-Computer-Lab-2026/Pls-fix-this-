// Rules: pure business functions with no database access
//
// The card gateway runs on Stripe in test mode (the "Advisely sandbox" account). A checkout is a
// pending payment with a Stripe PaymentIntent; the card page tokenizes the card with Stripe and
// confirms the intent in the browser, and only Stripe's signed webhook marks the payment paid.
// Stripe decides whether a card is approved; no real money moves.

export const GATEWAY_PROVIDER = 'stripe';

// What a checkout can pay for: a wallet top-up, or an extra-hours bill (req 91)
export const CHECKOUT_PURPOSES = ['wallet_top_up', 'extra_hours'];

// The cards saved to a student's account the first time they open the card page: Stripe's public
// test numbers, so Stripe gives each one its answer. Every student gets the same five numbers.
//   expiresIn: months from the month they are issued (0 = the end of this month, negative = already
//   expired). Only the resulting month and year are stored; Stripe checks the expiry on every charge.
//   outcome: what Stripe answers, for reference only (Stripe decides)
export const STARTER_CARDS = [
  { slot: 1, brand: 'visa', number: '4242424242424242', expiresIn: 36, outcome: 'approved' },
  { slot: 2, brand: 'mastercard', number: '5555555555554444', expiresIn: 0, outcome: 'approved until the month ends' },
  { slot: 3, brand: 'visa', number: '4000000000009995', expiresIn: 24, outcome: 'insufficient funds' },
  { slot: 4, brand: 'mastercard', number: '2223003122003222', expiresIn: -8, outcome: 'expired' },
  { slot: 5, brand: 'visa', number: '4000000000000002', expiresIn: 30, outcome: 'declined' },
];

export const STARTER_NUMBERS = STARTER_CARDS.map((card) => card.number);

// Amounts are whole piasters (1 EGP = 100 piasters). Stripe refuses charges worth less than about
// USD 0.50, so the smallest top-up is EGP 50.
export const AMOUNT_LIMITS = {
  wallet_top_up: { min: 50_00, max: 20_000_00 },
};

// A payment closed because Stripe's money had to be given back starts with this. A refunded payment
// is never applied again, even if Stripe sends its success a second time.
export const REFUNDED_PREFIX = 'Refunded: ';

export function wasRefunded(payment) {
  return payment.status === 'failed' && String(payment.failureReason ?? '').startsWith(REFUNDED_PREFIX);
}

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

// { year, month } moved by a number of months: ({ year: 2026, month: 11 }, 3) → { year: 2027, month: 2 }
export function addMonths({ year, month }, months) {
  const index = year * 12 + (month - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

// A card is good through the last day of its expiry month, so it has expired once that month is over
export function isCardExpired({ expMonth, expYear }, today) {
  return expYear * 12 + expMonth < today.year * 12 + today.month;
}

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

// Whether a student's saved cards must be issued (again): a slot is missing, or a card is from
// before Stripe (a random number Stripe would refuse)
export function needsStarterCards(cards) {
  const slots = new Set(cards.filter((card) => STARTER_NUMBERS.includes(card.number)).map((card) => card.slot));
  return STARTER_CARDS.some((spec) => !slots.has(spec.slot));
}

// A failed or cancelled attempt can be tried again, as long as it is for the same thing (for a bill:
// the same bill)
export function mayRetry(previous, purpose, financialRecordId = null) {
  if (previous.purpose !== purpose || !['failed', 'cancelled'].includes(previous.status)) return false;
  return String(previous.financialRecord ?? null) === String(financialRecordId ?? null);
}

// What Stripe is told about a checkout. Every value is a string (Stripe's metadata only holds text),
// and none of it is card data. Webhooks never trust it: a payment is found by its intent id.
export function intentDetails(payment) {
  const metadata = {
    paymentId: String(payment._id),
    paymentReference: payment.reference,
    studentId: String(payment.student),
    purpose: payment.purpose,
  };
  if (payment.financialRecord) metadata.financialRecordId = String(payment.financialRecord);
  const what = payment.purpose === 'wallet_top_up' ? 'Wallet top-up' : 'Extra credit hours';
  return { description: `${what} ${payment.reference}`, metadata };
}

// Whether a succeeded intent charged exactly what the payment asks for
export function intentMatchesPayment(intent, payment, currency) {
  return intent?.amount === payment.amount && String(intent?.currency).toLowerCase() === currency;
}

// Why Stripe declined the last try on an intent, or null when it has not declined one
export function declineReason(intent) {
  const error = intent?.last_payment_error;
  if (!error) return null;
  return error.message || 'The card was declined';
}

const twoDigits = (n) => String(n).padStart(2, '0');

// What the student is shown of a saved card: everything the form fills in. expired is worked out
// against today.
export function publicSavedCard(card, today) {
  return {
    id: String(card._id),
    brand: card.brand,
    number: card.number,
    last4: card.number.slice(-4),
    holderName: card.holderName,
    expMonth: twoDigits(card.expMonth),
    expYear: String(card.expYear),
    expired: isCardExpired(card, today),
  };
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
