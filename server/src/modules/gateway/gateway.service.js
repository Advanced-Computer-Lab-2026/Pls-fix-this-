// Service: the sandbox card gateway. It owns no collection: every attempt is a Payment (payments
// module) and a paid top-up is credited through the wallet module.
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { AppError, ConflictError } from '../../core/errors/AppError.js';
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
import { GATEWAY_PROVIDER, amountProblem, mayRetry, publicCheckout, resultOf } from './gateway.rules.js';

// The ids a real provider would hand out for its checkout session and its transaction
const providerId = (kind) => `sbx_${kind}_${randomBytes(12).toString('hex')}`;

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

// The provider's answer for a checkout. Approved: the payment is marked paid and, in the same
// transaction, the wallet is credited (top-up) or the bill is paid (extra hours). Anything else: the
// attempt is saved as failed with the reason.
export async function completeCheckout(user, reference, outcome) {
  const payment = await findGatewayPayment(reference, user.id);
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
