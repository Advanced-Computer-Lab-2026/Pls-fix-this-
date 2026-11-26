// Service: all business logic; the only file that uses the model
import Wallet from './wallet.model.js';
import LedgerEntry from './ledgerEntry.model.js';
import { debitProblem, mayHaveWallet, mayReceiveTopUp } from './wallet.rules.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById } from '../users/users.service.js';
import { getNextReference } from '../counters/counters.service.js';

// What a student is shown of a ledger entry. The rest of the document is bookkeeping: database
// ids, the idempotency key and the staff account that processed the entry.
const HISTORY_FIELDS = [
  '-_id',
  'reference',
  'type',
  'source',
  'amount',
  'balanceAfter',
  'payment',
  'paymentReference',
  'refundReference',
  'financialRecord',
  'extraHoursRequest',
  'description',
  'createdAt',
].join(' ');

export async function getMyWalletHistory(studentId) {
  // The route only checks the role, and both kinds of student have the role "student"
  const student = await findUserById(studentId);
  if (!mayHaveWallet(student)) throw new ForbiddenError('Only advising students have a wallet');

  // A student has exactly one wallet
  const wallet = await Wallet.findOne({ student: studentId }).lean();
  if (!wallet) throw new NotFoundError('Wallet not found');

  // Newest first. Entries saved at the same instant are ordered by id, so each resulting balance
  // still follows from the entry listed after it.
  const history = await LedgerEntry.find({ student: studentId })
    .select(HISTORY_FIELDS)
    .sort({ createdAt: -1, _id: -1 })
    .lean();

  return {
    // Money is stored as an integer number of piasters
    balance: wallet.balance,
    currency: wallet.currency,
    status: wallet.status,
    history,
  };
}

// Throws unless this student may top their wallet up: an advising student whose wallet is not frozen.
// A student with no wallet yet may: the wallet is created by its first credit.
export async function assertCanTopUp(studentId) {
  const student = await findUserById(studentId);
  if (!mayHaveWallet(student)) throw new ForbiddenError('Only advising students have a wallet');

  const wallet = await Wallet.findOne({ student: studentId }).select('status').lean();
  if (!mayReceiveTopUp(wallet)) throw new ConflictError('A frozen wallet cannot be topped up');
}

// Credits a paid top-up to the student's wallet: the balance and its ledger entry move together, so
// the caller passes the session of the transaction that also marks the payment paid.
//   payment: { id, reference, amount } of the paid gateway payment
// The idempotency key is unique, so the same payment can never be credited twice.
export async function creditTopUp(studentId, payment, { session } = {}) {
  const wallet = await Wallet.findOneAndUpdate(
    { student: studentId },
    { $inc: { balance: payment.amount }, $setOnInsert: { currency: 'EGP', status: 'active' } },
    { returnDocument: 'after', upsert: true, session }
  );

  const reference = await getNextReference('WTX', { session });
  const [entry] = await LedgerEntry.create(
    [
      {
        reference,
        wallet: wallet._id,
        student: studentId,
        type: 'credit',
        amount: payment.amount,
        balanceAfter: wallet.balance,
        source: 'wallet_top_up',
        payment: payment.id,
        paymentReference: payment.reference,
        idempotencyKey: `pay:${payment.id}`,
        description: `Card top-up ${payment.reference}`,
      },
    ],
    { session }
  );

  return {
    balance: wallet.balance,
    currency: wallet.currency,
    status: wallet.status,
    ledgerReference: entry.reference,
  };
}

// Req 91: pays an extra-hours bill from the wallet. The balance only goes down when the wallet is
// active and covers the whole amount, in the same update, so two payments can never overdraw it.
// The ledger entry moves with it in the caller's transaction (which also marks the bill paid).
//   charge: { paymentId, paymentReference, financialRecordId, extraHoursRequestId, amount, description }
export async function debitForExtraHours(studentId, charge, { session } = {}) {
  const wallet = await Wallet.findOneAndUpdate(
    { student: studentId, status: 'active', balance: { $gte: charge.amount } },
    { $inc: { balance: -charge.amount } },
    { returnDocument: 'after', session }
  );
  if (!wallet) {
    const current = await Wallet.findOne({ student: studentId }).session(session ?? null).lean();
    throw new ConflictError(debitProblem(current, charge.amount) ?? 'Your wallet could not be charged');
  }

  const reference = await getNextReference('WTX', { session });
  const [entry] = await LedgerEntry.create(
    [
      {
        reference,
        wallet: wallet._id,
        student: studentId,
        type: 'debit',
        amount: charge.amount,
        balanceAfter: wallet.balance,
        source: 'extra_hours_payment',
        payment: charge.paymentId,
        paymentReference: charge.paymentReference,
        financialRecord: charge.financialRecordId,
        extraHoursRequest: charge.extraHoursRequestId,
        idempotencyKey: `pay:${charge.paymentId}`,
        description: charge.description,
      },
    ],
    { session }
  );

  return {
    balance: wallet.balance,
    currency: wallet.currency,
    status: wallet.status,
    ledgerReference: entry.reference,
  };
}

// Req 102: puts a refunded extra-hours payment back in the student's wallet (created by this credit
// when they have none, e.g. they paid by card). The balance and its ledger entry move together in the
// caller's transaction, and the idempotency key refund:<paymentId> means a payment can never be
// refunded twice, even if two refunds race.
//   refund: { paymentId, paymentReference, refundReference, financialRecordId, extraHoursRequestId, amount, actor }
export async function creditRefund(studentId, refund, { session } = {}) {
  const wallet = await Wallet.findOneAndUpdate(
    { student: studentId },
    { $inc: { balance: refund.amount }, $setOnInsert: { currency: 'EGP', status: 'active' } },
    { returnDocument: 'after', upsert: true, session }
  );

  const reference = await getNextReference('WTX', { session });
  const [entry] = await LedgerEntry.create(
    [
      {
        reference,
        wallet: wallet._id,
        student: studentId,
        type: 'credit',
        amount: refund.amount,
        balanceAfter: wallet.balance,
        source: 'refund',
        payment: refund.paymentId,
        paymentReference: refund.paymentReference,
        refundReference: refund.refundReference,
        financialRecord: refund.financialRecordId,
        extraHoursRequest: refund.extraHoursRequestId,
        idempotencyKey: `refund:${refund.paymentId}`,
        description: `Refund ${refund.refundReference} of ${refund.paymentReference}`,
        createdBy: refund.actor,
      },
    ],
    { session }
  );

  return { balance: wallet.balance, currency: wallet.currency, ledgerReference: entry.reference };
}

// Req 94: the wallet entry (WTX-) of a payment made from the wallet, its transaction reference on the
// receipt. Null when the payment has none (e.g. a card payment). type 'credit' finds a card top-up's
// entry (its first credit: a later staff refund of the same payment is a credit too).
export async function findPaymentLedgerReference(paymentId, type = 'debit') {
  const entry = await LedgerEntry.findOne({ payment: paymentId, type })
    .sort({ createdAt: 1, _id: 1 })
    .select('reference')
    .lean();
  return entry?.reference ?? null;
}

// The student's balance for the Pay now dialog: null when they have no wallet yet
export async function findMyWalletBalance(studentId) {
  const wallet = await Wallet.findOne({ student: studentId }).select('balance currency status').lean();
  return wallet ? { balance: wallet.balance, currency: wallet.currency, status: wallet.status } : null;
}
