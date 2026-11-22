// Model: append-only credit ledger, one entry per change to a wallet balance
import mongoose from 'mongoose';
import {
  piasters,
  actorSnapshotSchema,
  USER_MODEL,
  EXTRA_HOURS_REQUEST_MODEL,
} from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const ledgerEntrySchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    wallet: { type: ObjectId, ref: 'Wallet', required: true },
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    type: { type: String, enum: ['credit', 'debit'], required: true },
    amount: piasters({ required: true, min: 1 }),
    balanceAfter: piasters({ required: true, min: 0 }),
    source: {
      type: String,
      enum: ['extra_hours_payment', 'refund', 'admin_adjustment', 'opening_balance', 'wallet_top_up'],
      required: true,
    },
    payment: { type: ObjectId, ref: 'Payment' },
    paymentReference: String,
    refundReference: String,
    financialRecord: { type: ObjectId, ref: 'FinancialRecord' },
    extraHoursRequest: { type: ObjectId, ref: EXTRA_HOURS_REQUEST_MODEL },
    // pay:<paymentId> or refund:<paymentId>, so each is applied only once
    idempotencyKey: { type: String, unique: true, sparse: true },
    description: String,
    createdBy: actorSnapshotSchema,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ledgerEntrySchema.index({ student: 1, createdAt: -1 });
ledgerEntrySchema.index({ wallet: 1, createdAt: -1 });

ledgerEntrySchema.pre('validate', function () {
  const hasPayment = this.payment != null;
  if (this.source === 'extra_hours_payment' && !(this.type === 'debit' && hasPayment)) {
    this.invalidate('source', 'extra_hours_payment must be a debit with a payment');
  }
  if (this.source === 'refund' && !(this.type === 'credit' && hasPayment)) {
    this.invalidate('source', 'refund must be a credit with a payment');
  }
  if (this.source === 'wallet_top_up' && !(this.type === 'credit' && hasPayment)) {
    this.invalidate('source', 'wallet_top_up must be a credit with a payment');
  }
  if (this.source === 'opening_balance' && this.type !== 'credit') {
    this.invalidate('source', 'opening_balance must be a credit');
  }
  if (this.source === 'admin_adjustment' && !this.createdBy?.userId) {
    this.invalidate('createdBy', 'admin_adjustment must record who made it');
  }
});

// Entries are never edited or deleted; a mistake is fixed by a new correcting entry
const appendOnly = () => {
  throw new Error('Ledger entries are append-only');
};

ledgerEntrySchema.pre('save', function () {
  if (!this.isNew) appendOnly();
});
ledgerEntrySchema.pre(['updateOne', 'deleteOne'], { document: true, query: true }, appendOnly);
ledgerEntrySchema.pre(
  [
    'updateMany',
    'findOneAndUpdate',
    'replaceOne',
    'findOneAndReplace',
    'deleteMany',
    'findOneAndDelete',
  ],
  appendOnly
);
ledgerEntrySchema.pre('bulkWrite', function (ops) {
  if (ops.some((op) => !op.insertOne)) appendOnly();
});

export default mongoose.model('LedgerEntry', ledgerEntrySchema);
