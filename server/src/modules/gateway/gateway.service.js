// Service: the card gateway (Stripe sandbox). Every attempt is a Payment (payments module) with a
// Stripe PaymentIntent behind it. The student types the card into Stripe's own fields, so no card
// data reaches this server. Only Stripe's signed webhook (handleEvent) pays an attempt: a top-up is
// then credited through the wallet module and a bill is settled through the payments module.
// Each student has a Stripe customer (GatewayCustomer) holding their saved cards; every checkout is
// opened for that customer, so a saved card can pay it.
import mongoose from 'mongoose';
import { AppError, NotFoundError } from '../../core/errors/AppError.js';
import { getStripe, constructWebhookEvent, STRIPE_CURRENCY } from '../../config/stripe.js';
import { cairoYearMonth } from '../../core/utils/cairoDate.js';
import GatewayCustomer from './gatewayCustomer.model.js';
import {
  createGatewayPayment,
  attachGatewaySession,
  findGatewayPayment,
  findGatewayPaymentBySession,
  markGatewayPaymentPaid,
  closeGatewayPayment,
  prepareBillCheckout,
  settleBillByGateway,
  recordBillPaymentFailure,
} from '../payments/payments.service.js';
import {
  assertCanTopUp,
  creditTopUp,
  findMyWalletBalance,
  findPaymentLedgerReference,
} from '../wallet/wallet.service.js';
import { findUserById } from '../users/users.service.js';
import {
  GATEWAY_PROVIDER,
  STARTER_CARDS,
  amountProblem,
  failureReasonOf,
  holderNameOf,
  intentMatches,
  publicCheckout,
  publicSavedCard,
  refundReasonOf,
  savedCardOrder,
} from './gateway.rules.js';

const isDuplicateKey = (error) =>
  error?.code === 11000 || [].concat(error?.writeErrors ?? []).some((e) => (e.code ?? e.err?.code) === 11000);

// A Stripe error as the response the student sees. The key and Stripe's internals stay on the server.
function providerError(error, message = 'The payment provider could not open the checkout. Please try again.') {
  if (error instanceof AppError) return error;
  if (error?.code === 'amount_too_small') return new AppError(400, 'This amount is too small for a card payment');
  if (error?.type === 'StripeConnectionError') {
    return new AppError(502, 'The payment provider could not be reached. Please try again.');
  }
  // Not from Stripe (e.g. the database): passed on unchanged for the error handler
  if (!error?.type?.startsWith('Stripe')) return error;
  console.error(`Stripe error (${error.type}): ${error.code ?? ''} ${error.message ?? ''}`);
  return new AppError(502, message);
}

// Closes a PaymentIntent the student can no longer finish here. Best effort: one that already
// succeeded cannot be cancelled, and its webhook still applies it.
function cancelIntentQuietly(intentId) {
  if (!intentId) return Promise.resolve();
  return getStripe()
    .paymentIntents.cancel(intentId)
    .catch(() => {});
}

// The student as the payments module records them in a bill's history
const actorFrom = (student) => ({
  id: String(student._id),
  name: student.fullName,
  email: student.gucEmail,
  role: student.role,
});

async function loadStudent(studentId) {
  const student = await findUserById(studentId);
  if (!student) throw new NotFoundError('The student account no longer exists');
  return actorFrom(student);
}

// The student's Stripe customer, created the first time it is needed. Two requests racing to create
// it get the same customer: Stripe's idempotency key makes the second create return the first one,
// and the unique index keeps one link per student.
async function customerOf(user) {
  const existing = await GatewayCustomer.findOne({ student: user.id }).lean();
  if (existing) return existing;
  const customer = await getStripe().customers.create(
    { name: holderNameOf(user.name), metadata: { studentId: String(user.id) } },
    { idempotencyKey: `customer:${user.id}` }
  );
  try {
    return (await GatewayCustomer.create({ student: user.id, stripeCustomerId: customer.id })).toObject();
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    return GatewayCustomer.findOne({ student: user.id }).lean();
  }
}

// Saves the sandbox starter cards (Stripe test payment methods) to the student's customer, in the
// student's name. Safe to run twice: each card's idempotency key returns the same saved card.
async function issueStarterCards(customer, user) {
  const stripe = getStripe();
  const holderName = holderNameOf(user.name);
  for (const spec of STARTER_CARDS) {
    const saved = await stripe.paymentMethods.attach(
      spec.token,
      { customer: customer.stripeCustomerId },
      { idempotencyKey: `starter:${customer.stripeCustomerId}:${spec.slot}` }
    );
    await stripe.paymentMethods.update(saved.id, {
      billing_details: { name: holderName },
      metadata: { slot: String(spec.slot) },
    });
  }
  await GatewayCustomer.updateOne({ _id: customer._id }, { $set: { starterCardsIssued: true } });
}

// The cards saved to the student's account on Stripe (brand, last four digits, name, expiry; never
// the number). A student opening the card page for the first time is given the starter cards.
export async function listSavedCards(user) {
  try {
    const customer = await customerOf(user);
    if (!customer.starterCardsIssued) await issueStarterCards(customer, user);
    const { data } = await getStripe().customers.listPaymentMethods(customer.stripeCustomerId, {
      type: 'card',
      limit: 20,
    });
    const today = cairoYearMonth();
    return { cards: [...data].sort(savedCardOrder).map((pm) => publicSavedCard(pm, today)) };
  } catch (error) {
    throw providerError(error, 'The payment provider could not load your saved cards. Please try again.');
  }
}

// Opens a checkout: a pending payment and a Stripe PaymentIntent for the same amount. The browser
// gets the intent's client secret, which only lets it show Stripe's card fields for this payment.
// For an extra-hours bill (req 91) the amount is the bill's total from the database, never one sent
// by the browser, and opening the checkout confirms nothing (req 90): only a successful payment does.
export async function createCheckout(user, { purpose, amount, financialRecordId }) {
  let charge;
  if (purpose === 'extra_hours') {
    charge = await prepareBillCheckout(user, financialRecordId);
  } else {
    const problem = amountProblem(purpose, amount);
    if (problem) throw new AppError(400, problem);
    await assertCanTopUp(user.id);
    charge = { amount, financialRecord: undefined };
  }

  const stripe = getStripe();
  // The checkout belongs to the student's Stripe customer, so one of their saved cards can pay it
  let customer;
  try {
    customer = await customerOf(user);
  } catch (error) {
    throw providerError(error);
  }
  const { payment, abandonedSessions } = await createGatewayPayment({
    studentId: user.id,
    purpose,
    amount: charge.amount,
    financialRecord: charge.financialRecord,
    provider: GATEWAY_PROVIDER,
  });
  await Promise.all(abandonedSessions.map(cancelIntentQuietly));

  let intent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount: payment.amount,
        currency: STRIPE_CURRENCY,
        customer: customer.stripeCustomerId,
        automatic_payment_methods: { enabled: true },
        description: purpose === 'extra_hours' ? `Extra hours bill (${payment.reference})` : `Wallet top-up (${payment.reference})`,
        metadata: {
          paymentId: String(payment._id),
          paymentReference: payment.reference,
          studentId: String(user.id),
          purpose,
          ...(payment.financialRecord && { financialRecordId: String(payment.financialRecord) }),
        },
      },
      // A retried request for the same payment gets the same intent back, never a second one
      { idempotencyKey: `checkout:${payment._id}` }
    );
  } catch (error) {
    await closeGatewayPayment(payment._id, 'failed', 'The payment provider could not open the checkout');
    throw providerError(error);
  }

  const saved = await attachGatewaySession(payment._id, intent.id);
  return { checkout: publicCheckout(saved), clientSecret: intent.client_secret };
}

// Where a checkout stands, for the card page to show once Stripe has taken the card (the webhook may
// arrive a moment later). A paid top-up comes with the new wallet balance and its ledger entry.
export async function getCheckout(user, reference) {
  const payment = await findGatewayPayment(reference, user.id);
  let wallet = null;
  if (payment.purpose === 'wallet_top_up' && payment.status === 'paid') {
    const [balance, ledgerReference] = await Promise.all([
      findMyWalletBalance(user.id),
      findPaymentLedgerReference(payment._id, 'credit'),
    ]);
    wallet = balance && { ...balance, ledgerReference };
  }
  return { checkout: publicCheckout(payment), wallet };
}

// The student closed the card page without paying
export async function cancelCheckout(user, reference) {
  const payment = await findGatewayPayment(reference, user.id);
  if (payment.status === 'pending') {
    await closeGatewayPayment(payment._id, 'cancelled', 'Cancelled by the student');
    await cancelIntentQuietly(payment.gateway?.sessionId);
  }
  // Whatever the outcome (already paid by a late webhook, already failed), the page is told the truth
  const current = await findGatewayPayment(reference, user.id);
  return { checkout: publicCheckout(current) };
}

// The event in a webhook, once its Stripe signature checks out against the raw body. Anything that
// was not signed by Stripe with our webhook secret is refused.
export function verifyEvent(rawBody, signature) {
  try {
    return constructWebhookEvent(rawBody, signature);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'Invalid Stripe signature');
  }
}

// Applies a verified Stripe event. Stripe may deliver an event more than once, or out of order, so
// every step is safe to repeat. Events this app does not use are ignored.
export async function handleEvent(event) {
  const intent = event?.data?.object;
  if (event?.type === 'payment_intent.succeeded') return applySucceeded(intent);
  if (event?.type === 'payment_intent.payment_failed') return applyFailed(intent);
  return null;
}

// Refusals that mean the money cannot be applied (the bill was settled another way meanwhile, the
// wallet is frozen, the student is gone), as opposed to the database being unreachable
const isRefusal = (error) => (error instanceof AppError && error.status < 500) || isDuplicateKey(error);

// Stripe took the money: in one transaction the payment is marked paid and the wallet is credited
// (top-up) or the bill is paid (extra hours). If that can no longer be done, the money goes back to
// the card through a Stripe refund and the attempt is closed with the reason.
async function applySucceeded(intent) {
  const payment = await findGatewayPaymentBySession(intent?.id);
  if (!payment || payment.status === 'paid') return;
  if (!intentMatches(payment, intent)) {
    console.warn(`Stripe ${intent.id}: amount or currency differs from ${payment.reference}; not applied`);
    return;
  }

  try {
    const student = await loadStudent(payment.student);
    if (payment.purpose === 'wallet_top_up') await assertCanTopUp(payment.student);
    await mongoose.connection.transaction(async (session) => {
      const paid = await markGatewayPaymentPaid(payment._id, intent.id, { session });
      // Another delivery of the same event got here first
      if (!paid) return;
      if (paid.purpose === 'wallet_top_up') {
        await creditTopUp(paid.student, { id: paid._id, reference: paid.reference, amount: paid.amount }, { session });
      } else {
        await settleBillByGateway(paid, student, { session });
      }
    });
  } catch (error) {
    if (!isRefusal(error)) throw error;
    const current = await findGatewayPaymentBySession(intent.id);
    if (!current || current.status === 'paid') return;
    await getStripe().refunds.create(
      { payment_intent: intent.id, metadata: { paymentReference: current.reference } },
      { idempotencyKey: `refund:${intent.id}` }
    );
    await closeGatewayPayment(current._id, 'failed', refundReasonOf(error), ['pending', 'failed', 'cancelled']);
    console.warn(`Stripe ${intent.id}: ${current.reference} could not be applied and was refunded`);
  }
}

// The card was declined. The attempt shows as failed (for a bill, also in its request's history,
// req 95). The intent stays open on Stripe, so the student may try another card on the same page; if
// that succeeds, applySucceeded pays this same attempt.
async function applyFailed(intent) {
  const payment = await findGatewayPaymentBySession(intent?.id);
  if (!payment || payment.status !== 'pending') return;
  const failed = await closeGatewayPayment(payment._id, 'failed', failureReasonOf(intent));
  if (failed?.purpose === 'extra_hours') {
    const student = await findUserById(failed.student);
    if (student) await recordBillPaymentFailure(failed, actorFrom(student));
  }
}
