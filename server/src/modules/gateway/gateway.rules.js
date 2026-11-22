// Rules: pure business functions with no database access
//
// The sandbox card gateway. It behaves like a hosted payment provider and the bank behind it: a
// checkout is opened, the card is entered and sent here, and the card is checked against the cards
// the sandbox bank has issued (number, name, expiry, security code, status, balance). The expiry is
// compared with today's date on every payment, so a card expires on its own when its month ends.
// No real money moves.

export const GATEWAY_PROVIDER = 'sandbox';

// What a checkout can pay for: a wallet top-up, or an extra-hours bill (req 91)
export const CHECKOUT_PURPOSES = ['wallet_top_up', 'extra_hours'];

// The bank's answers for a card
export const CARD_OUTCOMES = [
  'approved',
  'declined',
  'insufficient_funds',
  'expired_card',
  'unknown_card',
  'details_mismatch',
  'wrong_cvv',
];

const FAILURE_REASONS = {
  declined: 'The card was declined',
  insufficient_funds: 'The card has insufficient funds',
  expired_card: 'The card has expired',
  unknown_card: 'The card was not recognised',
  details_mismatch: 'The name or expiry date does not match this card',
  wrong_cvv: 'The security code is incorrect',
};

// Every sandbox card's security code (the bank keeps only its hash)
export const SANDBOX_CVV = '123';

// The cards saved to a student's account the first time they open the card page.
//   expiresIn: months from the month they are issued (0 = the end of this month, negative = already
//   expired). Only the resulting month and year are stored; whether it has expired is worked out
//   at payment time.   balance: what the card can still spend, in piasters
export const STARTER_CARDS = [
  { slot: 1, brand: 'visa', prefix: '4', expiresIn: 36, balance: 50_000_00, status: 'active' },
  { slot: 2, brand: 'mastercard', prefix: '51', expiresIn: 0, balance: 25_000_00, status: 'active' },
  { slot: 3, brand: 'visa', prefix: '4', expiresIn: 24, balance: 150_00, status: 'active' },
  { slot: 4, brand: 'mastercard', prefix: '55', expiresIn: -8, balance: 30_000_00, status: 'active' },
  { slot: 5, brand: 'visa', prefix: '4', expiresIn: 30, balance: 40_000_00, status: 'blocked' },
];

export const CARD_NUMBER_LENGTH = 16;

// Amounts are whole piasters (1 EGP = 100 piasters)
export const AMOUNT_LIMITS = {
  wallet_top_up: { min: 10_00, max: 20_000_00 },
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

// { year, month } moved by a number of months: ({ year: 2026, month: 11 }, 3) → { year: 2027, month: 2 }
export function addMonths({ year, month }, months) {
  const index = year * 12 + (month - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

// A card is good through the last day of its expiry month, so it has expired once that month is over
export function isCardExpired({ expMonth, expYear }, today) {
  return expYear * 12 + expMonth < today.year * 12 + today.month;
}

// The Luhn check digit that makes partial + digit a valid card number
export function luhnCheckDigit(partial) {
  let sum = 0;
  for (let i = 0; i < partial.length; i += 1) {
    let digit = Number(partial[partial.length - 1 - i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return String((10 - (sum % 10)) % 10);
}

// A full card number from the brand's prefix and enough body digits (the caller picks them at random)
export function cardNumberFrom(prefix, bodyDigits, length = CARD_NUMBER_LENGTH) {
  const partial = (prefix + bodyDigits).slice(0, length - 1);
  return partial + luhnCheckDigit(partial);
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

const sameName = (a, b) => holderNameOf(a) === holderNameOf(b);

// The bank's answer for a card entered at checkout.
//   card: the issued card with that number, or null    entered: { name, month: '01', year: '2029' }
//   cvvMatches: whether the entered security code is the card's    amount: piasters    today: { year, month }
export function cardDecision({ card, entered, cvvMatches, amount, today }) {
  if (!card) return 'unknown_card';
  const sameExpiry = Number(entered.month) === card.expMonth && Number(entered.year) === card.expYear;
  if (!sameExpiry || !sameName(entered.name, card.holderName)) return 'details_mismatch';
  if (isCardExpired(card, today)) return 'expired_card';
  if (!cvvMatches) return 'wrong_cvv';
  if (card.status !== 'active') return 'declined';
  if (card.balance < amount) return 'insufficient_funds';
  return 'approved';
}

// The bank's answer as the payment's new status: → { status: 'paid' } or { status: 'failed', failureReason }
export function resultOf(outcome) {
  if (outcome === 'approved') return { status: 'paid' };
  return { status: 'failed', failureReason: FAILURE_REASONS[outcome] ?? FAILURE_REASONS.declined };
}

// A failed or cancelled attempt can be tried again, as long as it is for the same thing (for a bill:
// the same bill)
export function mayRetry(previous, purpose, financialRecordId = null) {
  if (previous.purpose !== purpose || !['failed', 'cancelled'].includes(previous.status)) return false;
  return String(previous.financialRecord ?? null) === String(financialRecordId ?? null);
}

const twoDigits = (n) => String(n).padStart(2, '0');

// What the student is shown of a saved card: everything the form fills in except the security
// code, which is never stored in a readable form. expired is worked out against today.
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
