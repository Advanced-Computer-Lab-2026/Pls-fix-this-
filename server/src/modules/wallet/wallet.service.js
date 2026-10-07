// Service: all business logic; the only file that uses the model
import Wallet from './wallet.model.js';
import LedgerEntry from './ledgerEntry.model.js';
import { mayHaveWallet } from './wallet.rules.js';
import { ForbiddenError, NotFoundError } from '../../core/errors/AppError.js';
import { findUserById } from '../users/users.service.js';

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
