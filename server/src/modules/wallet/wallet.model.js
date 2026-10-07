// Model: one wallet per student, holding the current balance
import mongoose from 'mongoose';
import { piasters, USER_MODEL } from '../../core/utils/schemaHelpers.js';

const walletSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: USER_MODEL,
      required: true,
      unique: true,
    },
    // Cached copy of the ledger total; only moves together with a ledger entry
    balance: piasters({ required: true, min: 0 }),
    currency: { type: String, default: 'EGP' },
    status: { type: String, enum: ['active', 'frozen'], default: 'active' },
  },
  { timestamps: true }
);

export default mongoose.model('Wallet', walletSchema);
