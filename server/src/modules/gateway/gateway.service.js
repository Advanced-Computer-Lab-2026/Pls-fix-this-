// Service: the card gateway, on Stripe in test mode. Every attempt is a Payment (payments module) with
// a Stripe PaymentIntent; the browser confirms the intent with Stripe, and only Stripe's signed
// webhook marks the payment paid, crediting the wallet (wallet module) or paying the bill (payments
// module) exactly once. The gateway owns one collection: the Stripe test cards saved to each student's
// account (GatewayCard), offered on the card page.
import mongoose from 'mongoose';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';
import { cairoYearMonth } from '../../core/utils/cairoDate.js';
import { STRIPE_CURRENCY, constructWebhookEvent, getStripe } from '../../config/stripe.js';
import GatewayCard from './gatewayCard.model.js';
import {
  attachGatewaySession,
  closeGatewayPayment,
  createGatewayPayment,
  findGatewayPayment,
  findGatewayPaymentBySession,
  markGatewayPaymentPaid,
  prepareBillCheckout,
  recordBillPaymentFailure,
  notifyBillPaidByGateway,
  settleBillByGateway,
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
  REFUNDED_PREFIX,
  STARTER_CARDS,
  STARTER_NUMBERS,
  addMonths,
  amountProblem,
  declineReason,
  holderNameOf,
  intentDetails,
  intentMatchesPayment,
  mayRetry,
  needsStarterCards,
  publicCheckout,
  publicSavedCard,
  wasRefunded,
} from './gateway.rules.js';

// A succeeded payment may still have to be refused when it arrives (the bill was settled another way
// meanwhile, the wallet was frozen, the student is gone); every status a webhook may move to paid
const PAYABLE_STATUSES = ['pending', 'failed', 'cancelled'];

const isDuplicateKey = (error) =>
  error?.code === 11000 || [].concat(error?.writeErrors ?? []).some((e) => (e.code ?? e.err?.code) === 11000);

// Applying a success was refused for a business reason (so the money goes back), as opposed to a
// failure such as the database being down (so the webhook answers 500 and Stripe sends it again)
const isRefusal = (error) =>
  (error instanceof AppError && error.status < 500) || (isDuplicateKey(error) && /one_paid_per_bill/.test(error.message));

// Cancels intents on Stripe that can no longer be paid from our side. Best effort: one that was paid
// meanwhile cannot be cancelled, and its success still arrives through the webhook.
async function cancelIntents(intentIds) {
  if (!intentIds.length) return;
  const stripe = getStripe();
  await Promise.all(intentIds.map((id) => stripe.paymentIntents.cancel(id).catch(() => null)));
}

// The student as the payments module records actors: { id, name, email, role }, or null if gone
async function studentActor(studentId) {
  const user = await findUserById(studentId);
  if (!user) return null;
  return { id: String(user._id), name: user.fullName, email: user.gucEmail, role: user.role };
}

// ---------- Saved cards ----------

// Issues the starter cards a student does not have yet. Safe to run twice at once: each card is
// keyed by (student, slot), so a second run inserts nothing.
async function issueStarterCards(user, today) {
  const holderName = holderNameOf(user.name);
  const operations = STARTER_CARDS.map((spec) => {
    const expiry = addMonths(today, spec.expiresIn);
    return {
      updateOne: {
        filter: { holder: user.id, slot: spec.slot },
        update: {
          $setOnInsert: {
            brand: spec.brand,
            number: spec.number,
            holderName,
            expMonth: expiry.month,
            expYear: expiry.year,
          },
        },
        upsert: true,
      },
    };
  });
  try {
    await GatewayCard.bulkWrite(operations, { ordered: false });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
}

// The cards saved to the student's account. A student opening the card page for the first time is
// issued Stripe's test cards; cards from before Stripe (numbers Stripe would refuse) are replaced.
export async function listSavedCards(user) {
  const today = cairoYearMonth();
  let cards = await GatewayCard.find({ holder: user.id }).sort({ slot: 1 }).lean();
  if (needsStarterCards(cards)) {
    await GatewayCard.deleteMany({ holder: user.id, number: { $nin: STARTER_NUMBERS } });
    await issueStarterCards(user, today);
    cards = await GatewayCard.find({ holder: user.id }).sort({ slot: 1 }).lean();
  }
  return { cards: cards.map((card) => publicSavedCard(card, today)) };
}

// ---------- Checkouts ----------

// The attempt a retry replaces, as it is now. A decline's webhook may not have arrived yet, so a
// still-pending attempt is checked with Stripe: if Stripe declined it, it is closed as failed here
// (the webhook then finds it closed and does nothing), and its intent is cancelled.
async function settlePreviousAttempt(previous, user) {
  if (previous.status !== 'pending' || !previous.gateway?.sessionId) return previous;
  const intent = await getStripe().paymentIntents.retrieve(previous.gateway.sessionId);
  const reason = intent.status === 'requires_payment_method' ? declineReason(intent) : null;
  if (!reason) return previous;

  const failed = await closeGatewayPayment(previous._id, 'failed', reason);
  if (failed?.purpose === 'extra_hours') await recordBillPaymentFailure(failed, user);
  await cancelIntents([intent.id]);
  return failed ?? (await findGatewayPayment(previous.reference, user.id));
}

// Opens a checkout: a pending payment and its Stripe PaymentIntent, which the card page confirms.
// retryOf is the reference of a failed or cancelled attempt this one replaces.
// For an extra-hours bill (req 91) the amount is the bill's total, and opening the checkout confirms
// the pay now choice (req 90). → { checkout, clientSecret }
export async function createCheckout(user, { purpose, amount, financialRecordId, retryOf }) {
  const stripe = getStripe();

  let attemptNo = 1;
  if (retryOf) {
    const previous = await settlePreviousAttempt(await findGatewayPayment(retryOf, user.id), user);
    if (!mayRetry(previous, purpose, financialRecordId)) {
      throw new ConflictError('Only a failed or cancelled checkout can be retried');
    }
    attemptNo = previous.attemptNo + 1;
  }

  let charge;
  if (purpose === 'extra_hours') {
    charge = await prepareBillCheckout(user, financialRecordId);
  } else {
    const problem = amountProblem(purpose, amount);
    if (problem) throw new AppError(400, problem);
    await assertCanTopUp(user.id);
    charge = { amount, financialRecord: undefined };
  }

  const { payment, abandonedSessionIds } = await createGatewayPayment({
    studentId: user.id,
    purpose,
    amount: charge.amount,
    financialRecord: charge.financialRecord,
    provider: GATEWAY_PROVIDER,
    attemptNo,
  });
  await cancelIntents(abandonedSessionIds);

  let intent;
  try {
    intent = await stripe.paymentIntents.create(
      {
        amount: payment.amount,
        currency: STRIPE_CURRENCY,
        automatic_payment_methods: { enabled: true },
        ...intentDetails(payment),
      },
      { idempotencyKey: `checkout:${payment._id}` }
    );
  } catch (error) {
    // Stripe's own message stays in the server log; the student gets a plain one
    console.error(`Stripe could not open a PaymentIntent for ${payment.reference}: ${error.message}`);
    await closeGatewayPayment(payment._id, 'failed', 'The card payment could not be started');
    if (error.code === 'amount_too_small') throw new AppError(400, 'This amount is too small for a card payment');
    throw new AppError(502, 'The card payment service is not available right now. Please try again in a moment.');
  }

  const opened = await attachGatewaySession(payment._id, intent.id);
  return { checkout: publicCheckout(opened), clientSecret: intent.client_secret };
}

// The checkout as it is now, which the card page polls after Stripe accepted the card.
// wallet: { balance, currency, status, ledgerReference } once a top-up is paid, else null
export async function getCheckout(user, reference) {
  const payment = await findGatewayPayment(reference, user.id);
  let wallet = null;
  if (payment.status === 'paid' && payment.purpose === 'wallet_top_up') {
    const [balance, ledgerReference] = await Promise.all([
      findMyWalletBalance(user.id),
      findPaymentLedgerReference(payment._id, 'credit'),
    ]);
    if (balance) wallet = { ...balance, ledgerReference };
  }
  return { checkout: publicCheckout(payment), wallet };
}

// The student closed the card page without paying
export async function cancelCheckout(user, reference) {
  const payment = await findGatewayPayment(reference, user.id);
  if (payment.status === 'cancelled') return { checkout: publicCheckout(payment) };
  if (payment.status !== 'pending') throw new ConflictError(`This checkout is already ${payment.status}`);

  const cancelled = await closeGatewayPayment(payment._id, 'cancelled', 'Cancelled by the student');
  if (!cancelled) throw new ConflictError('This checkout is no longer open');
  if (cancelled.gateway?.sessionId) await cancelIntents([cancelled.gateway.sessionId]);
  return { checkout: publicCheckout(cancelled) };
}

// ---------- Stripe webhook ----------

// The event Stripe sent, once its signature is checked against the raw body
export function verifyEvent(rawBody, signature) {
  try {
    return constructWebhookEvent(rawBody, signature);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, 'Invalid Stripe signature');
  }
}

// Gives Stripe's money back to the card. Keyed by the intent, so it is safe to send again.
function refundIntent(intent) {
  return getStripe().refunds.create({ payment_intent: intent.id }, { idempotencyKey: `refund:${intent.id}` });
}

// A success we cannot apply: the attempt is closed first (only if it is still not paid, so a
// delivery that applied it meanwhile wins), then the money goes back. If the refund call fails, the
// webhook answers 500, Stripe sends the event again, and the refund is retried (wasRefunded below).
async function refuseSucceeded(intent, payment, reason) {
  const closed = await closeGatewayPayment(payment._id, 'failed', `${REFUNDED_PREFIX}${reason}`, PAYABLE_STATUSES);
  if (!closed) return;
  await refundIntent(intent);
  console.warn(`Stripe ${intent.id} (${payment.reference}) was refunded: ${reason}`);
}

// payment_intent.succeeded: in one transaction the payment is marked paid and the wallet credited
// (top-up) or the bill paid (extra hours). The status-guarded update, the ledger's pay:<paymentId>
// key and the unique transaction reference make a second delivery change nothing.
async function applySucceeded(intent) {
  const payment = await findGatewayPaymentBySession(intent.id);
  if (!payment || payment.status === 'paid') return;
  if (wasRefunded(payment)) {
    await refundIntent(intent);
    return;
  }
  if (!intentMatchesPayment(intent, payment, STRIPE_CURRENCY)) {
    console.warn(`Stripe ${intent.id} does not match ${payment.reference} (amount or currency); ignored`);
    return;
  }

  try {
    const student = await studentActor(payment.student);
    if (!student) throw new NotFoundError('The student no longer exists');
    const isTopUp = payment.purpose === 'wallet_top_up';
    if (isTopUp) await assertCanTopUp(payment.student);

    let billPaid = null;
    await mongoose.connection.transaction(async (session) => {
      billPaid = null; // a retried transaction starts over
      const paid = await markGatewayPaymentPaid(payment._id, intent.id, { session, fromStatuses: PAYABLE_STATUSES });
      if (!paid) return; // already applied (or refunded) by another delivery
      if (isTopUp) {
        await creditTopUp(paid.student, { id: paid._id, reference: paid.reference, amount: paid.amount }, { session });
      } else {
        await settleBillByGateway(paid, student, { session });
        billPaid = paid;
      }
    });
    // Only after the commit, and only for the delivery that applied it (req 117)
    if (billPaid) await notifyBillPaidByGateway(billPaid);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    await refuseSucceeded(intent, payment, isDuplicateKey(error) ? 'This bill is already paid' : error.message);
  }
}

// payment_intent.payment_failed: an open attempt is closed as failed with Stripe's reason
async function applyFailed(intent) {
  const payment = await findGatewayPaymentBySession(intent.id);
  if (!payment || payment.status !== 'pending') return;
  const failed = await closeGatewayPayment(payment._id, 'failed', declineReason(intent) ?? 'The card was declined');
  if (failed?.purpose !== 'extra_hours') return;
  const student = await studentActor(failed.student);
  if (student) await recordBillPaymentFailure(failed, student);
}

const HANDLERS = {
  'payment_intent.succeeded': applySucceeded,
  'payment_intent.payment_failed': applyFailed,
};

// Applies one verified Stripe event; any other event type is ignored
export async function handleEvent(event) {
  const handler = HANDLERS[event?.type];
  if (handler) await handler(event.data.object);
  return { received: true };
}
