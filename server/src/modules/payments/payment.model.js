// Model: one payment attempt (wallet or gateway), with its refund embedded. An attempt either pays an
// extra-hours bill or tops the wallet up through the card gateway.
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
    // What the money is for. A wallet top-up has no bill, so it has no financialRecord
    purpose: { type: String, enum: ['extra_hours', 'wallet_top_up'], default: 'extra_hours' },
    financialRecord: {
      type: ObjectId,
      ref: 'FinancialRecord',
      required: [
        function () {
          return this.purpose !== 'wallet_top_up';
        },
        'financialRecord is required for an extra-hours payment',
      ],
    },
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
// At most one paid and one pending payment per bill. Top-ups have no bill, so they are left out of
// both indexes (a missing field would otherwise count as one shared "null" bill). These replace
// one_paid_per_financialRecord and one_pending_per_financialRecord, which covered every payment:
// run `npm run migrate:payment-indexes` once on a database that still has the old pair.
paymentSchema.index(
  { financialRecord: 1 },
  {
    name: 'one_paid_per_bill',
    unique: true,
    partialFilterExpression: { status: 'paid', financialRecord: { $exists: true } },
  }
);
paymentSchema.index(
  { financialRecord: 1 },
  {
    name: 'one_pending_per_bill',
    unique: true,
    partialFilterExpression: { status: 'pending', financialRecord: { $exists: true } },
  }
);
paymentSchema.index({ student: 1, createdAt: -1 });

paymentSchema.pre('validate', function () {
  const { provider, transactionRef, sessionId } = this.gateway ?? {};
  if (this.method === 'wallet' && (provider || transactionRef || sessionId)) {
    this.invalidate('gateway', 'wallet payments have no gateway details');
  }
  if (this.purpose === 'wallet_top_up' && (this.method !== 'gateway' || this.financialRecord != null)) {
    this.invalidate('purpose', 'a wallet top-up is a gateway payment with no financial record');
  }
  if ((this.status === 'paid') !== (this.paidAt != null)) {
    this.invalidate('paidAt', 'paidAt must be set exactly when status is paid');
  }
});

export default mongoose.model('Payment', paymentSchema);
