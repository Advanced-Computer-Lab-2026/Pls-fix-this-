// Service: all business logic; the only file that uses the model
import Wallet from './wallet.model.js'; 
import LedgerEntry from './ledgerEntry.model.js'; 
import { NotFoundError } from '../../core/errors/AppError.js';

export async function getMyWalletHistory(studentId) {
  // A student has exactly one wallet
  const wallet = await Wallet.findOne({ student: studentId }).lean();
  
  if (!wallet) {
    throw new NotFoundError('Wallet not found. ');
  }

  // Fetch history using the student ID copied to the ledger entry for direct querying[cite: 11]
  const history = await LedgerEntry.find({ student: studentId })
    .sort({ createdAt: -1 })
    .lean();

  return {
    // Money is stored as an integer number of piasters[cite: 9]
    balance: wallet.balance, 
    currency: wallet.currency,
    status: wallet.status,
    history
  };
}