// Model: one pay-now attempt (wallet or gateway), with its refund embedded
import mongoose from 'mongoose';
import { integer, piasters, actorSnapshotSchema, USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

// A payment can be refunded at most once, so the refund lives inside it
const refundSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true },
    amount: piasters({ required: true, min: 1 }),
    reason: { type: String, required: true },
    processedBy: actorSnapshotSchema,
    ledgerReference: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    financialRecord: { type: ObjectId, ref: 'FinancialRecord', required: true },
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    method: { type: String, enum: ['wallet', 'gateway'], required: true },
    amount: piasters({ required: true, min: 1 }),
    status: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'cancelled'],
      default: 'pending',
    },
    attemptNo: integer({ default: 1, min: 1 }),
    // Details from the payment provider; no card data is ever stored
    gateway: {
      provider: String,
      transactionRef: String,
      sessionId: String,
    },
    failureReason: String,
    paidAt: Date,
    refund: { type: refundSchema, default: null },
  },
  { timestamps: true }
);

paymentSchema.index({ 'gateway.transactionRef': 1 }, { unique: true, sparse: true });
paymentSchema.index({ 'refund.reference': 1 }, { unique: true, sparse: true });
// At most one paid and one pending payment per bill
paymentSchema.index(
  { financialRecord: 1 },
  {
    name: 'one_paid_per_financialRecord',
    unique: true,
    partialFilterExpression: { status: 'paid' },
  }
);
paymentSchema.index(
  { financialRecord: 1 },
  {
    name: 'one_pending_per_financialRecord',
    unique: true,
    partialFilterExpression: { status: 'pending' },
  }
);
paymentSchema.index({ student: 1, createdAt: -1 });

paymentSchema.pre('validate', function () {
  const { provider, transactionRef, sessionId } = this.gateway ?? {};
  if (this.method === 'wallet' && (provider || transactionRef || sessionId)) {
    this.invalidate('gateway', 'wallet payments have no gateway details');
  }
  if ((this.status === 'paid') !== (this.paidAt != null)) {
    this.invalidate('paidAt', 'paidAt must be set exactly when status is paid');
  }
});

export default mongoose.model('Payment', paymentSchema);
