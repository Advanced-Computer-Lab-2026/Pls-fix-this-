// Service: the sandbox card gateway and the bank behind it. Every attempt is a Payment (payments
// module) and a paid top-up is credited through the wallet module. The gateway owns one collection:
// the cards the sandbox bank has issued (GatewayCard), which every card entered is checked against.
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { randomBytes, randomInt } from 'node:crypto';
import { AppError, ConflictError } from '../../core/errors/AppError.js';
import { cairoYearMonth } from '../../core/utils/cairoDate.js';
import GatewayCard from './gatewayCard.model.js';
import {
  createGatewayPayment,
  findGatewayPayment,
  markGatewayPaymentPaid,
  closeGatewayPayment,
  prepareBillCheckout,
  settleBillByGateway,
  recordBillPaymentFailure,
} from '../payments/payments.service.js';
import { assertCanTopUp, creditTopUp } from '../wallet/wallet.service.js';
import {
  CARD_NUMBER_LENGTH,
  GATEWAY_PROVIDER,
  SANDBOX_CVV,
  STARTER_CARDS,
  addMonths,
  amountProblem,
  cardDecision,
  cardNumberFrom,
  holderNameOf,
  mayRetry,
  publicCheckout,
  publicSavedCard,
  resultOf,
} from './gateway.rules.js';

// The ids a real provider would hand out for its checkout session and its transaction
const providerId = (kind) => `sbx_${kind}_${randomBytes(12).toString('hex')}`;

const randomDigits = (count) => Array.from({ length: count }, () => randomInt(10)).join('');

const isDuplicateKey = (error) =>
  error?.code === 11000 || [].concat(error?.writeErrors ?? []).some((e) => (e.code ?? e.err?.code) === 11000);

// Issues the starter cards a student does not have yet. Safe to run twice at once: each card is
// keyed by (student, slot), so a second run inserts nothing.
async function issueStarterCards(user, today) {
  const cvvHash = await bcrypt.hash(SANDBOX_CVV, 10);
  const holderName = holderNameOf(user.name);
  const operations = STARTER_CARDS.map((spec) => {
    const expiry = addMonths(today, spec.expiresIn);
    return {
      updateOne: {
        filter: { holder: user.id, slot: spec.slot },
        update: {
          $setOnInsert: {
            brand: spec.brand,
            number: cardNumberFrom(spec.prefix, randomDigits(CARD_NUMBER_LENGTH)),
            holderName,
            expMonth: expiry.month,
            expYear: expiry.year,
            cvvHash,
            balance: spec.balance,
            status: spec.status,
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
// issued the sandbox starter cards.
export async function listSavedCards(user) {
  const today = cairoYearMonth();
  let cards = await GatewayCard.find({ holder: user.id }).sort({ slot: 1 }).lean();
  if (cards.length < STARTER_CARDS.length) {
    await issueStarterCards(user, today);
    cards = await GatewayCard.find({ holder: user.id }).sort({ slot: 1 }).lean();
  }
  return { cards: cards.map((card) => publicSavedCard(card, today)) };
}

// The bank checks the card entered at checkout against the cards it has issued. The expiry is
// compared with today's date now, not taken from anything stored about the card.
async function judgeCard(entered, amount) {
  const card = await GatewayCard.findOne({ number: entered.number }).lean();
  const cvvMatches = card ? await bcrypt.compare(entered.cvv, card.cvvHash) : false;
  const outcome = cardDecision({ card, entered, cvvMatches, amount, today: cairoYearMonth() });
  return { outcome, cardId: card?._id ?? null };
}

// Opens a checkout: a pending payment the card page then completes or cancels.
// retryOf is the reference of a failed or cancelled attempt this one replaces.
// For an extra-hours bill (req 91) the amount is the bill's total, and opening the checkout confirms
// the pay now choice (req 90).
export async function createCheckout(user, { purpose, amount, financialRecordId, retryOf }) {
  let attemptNo = 1;
  if (retryOf) {
    const previous = await findGatewayPayment(retryOf, user.id);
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

  const payment = await createGatewayPayment({
    studentId: user.id,
    purpose,
    amount: charge.amount,
    financialRecord: charge.financialRecord,
    provider: GATEWAY_PROVIDER,
    sessionId: providerId('cs'),
    attemptNo,
  });
  return { checkout: publicCheckout(payment) };
}

// Pays a checkout with the card entered. The bank checks the card; approved: in one transaction the
// payment is marked paid, the card is charged, and the wallet is credited (top-up) or the bill is
// paid (extra hours). Anything else: the attempt is saved as failed with the reason. Nothing about
// the card is stored on the payment.
export async function completeCheckout(user, reference, card) {
  const payment = await findGatewayPayment(reference, user.id);
  const { outcome, cardId } = await judgeCard(card, payment.amount);
  const result = resultOf(outcome);

  if (payment.status !== 'pending') {
    // The same answer sent twice (a retry after a lost response) changes nothing
    if (payment.status === result.status) return { checkout: publicCheckout(payment), wallet: null };
    throw new ConflictError(`This checkout is already ${payment.status}`);
  }

  if (result.status === 'failed') {
    const failed = await closeGatewayPayment(payment._id, 'failed', result.failureReason);
    if (!failed) throw new ConflictError('This checkout is no longer open');
    if (failed.purpose === 'extra_hours') await recordBillPaymentFailure(failed, user);
    return { checkout: publicCheckout(failed), wallet: null };
  }

  const isTopUp = payment.purpose === 'wallet_top_up';
  if (isTopUp) await assertCanTopUp(user.id);
  let paid;
  let wallet = null;
  await mongoose.connection.transaction(async (session) => {
    paid = await markGatewayPaymentPaid(payment._id, providerId('txn'), { session });
    if (!paid) throw new ConflictError('This checkout is no longer open');
    // Charged only if the card can still cover it (another payment may have spent it meanwhile)
    const charged = await GatewayCard.findOneAndUpdate(
      { _id: cardId, status: 'active', balance: { $gte: paid.amount } },
      { $inc: { balance: -paid.amount } },
      { session }
    );
    if (!charged) throw new ConflictError('The card has insufficient funds');
    if (isTopUp) {
      wallet = await creditTopUp(user.id, { id: paid._id, reference: paid.reference, amount: paid.amount }, { session });
    } else {
      await settleBillByGateway(paid, user, { session });
    }
  });
  return { checkout: publicCheckout(paid), wallet };
}

// The student closed the card page without paying
export async function cancelCheckout(user, reference) {
  const payment = await findGatewayPayment(reference, user.id);
  if (payment.status === 'cancelled') return { checkout: publicCheckout(payment) };
  if (payment.status !== 'pending') throw new ConflictError(`This checkout is already ${payment.status}`);

  const cancelled = await closeGatewayPayment(payment._id, 'cancelled', 'Cancelled by the student');
  if (!cancelled) throw new ConflictError('This checkout is no longer open');
  return { checkout: publicCheckout(cancelled) };
}
