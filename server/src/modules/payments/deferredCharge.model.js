// Model: one bill moved to the student's next installment (no money moves)
import mongoose from 'mongoose';
import { piasters, actorSnapshotSchema, USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const deferredChargeSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    financialRecord: {
      type: ObjectId,
      ref: 'FinancialRecord',
      required: true,
      unique: true,
    },
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    amount: piasters({ required: true, min: 1 }),
    installmentLabel: { type: String, required: true },
    status: { type: String, enum: ['pending', 'billed', 'cancelled'], default: 'pending' },
    cancelled: {
      at: Date,
      by: actorSnapshotSchema,
      reason: String,
    },
  },
  { timestamps: true }
);

deferredChargeSchema.index({ student: 1, createdAt: -1 });
deferredChargeSchema.index({ status: 1, createdAt: -1 });

deferredChargeSchema.pre('validate', function () {
  const { at, by, reason } = this.cancelled ?? {};
  if (this.status !== 'cancelled' && (at || by || reason)) {
    this.invalidate('cancelled', 'cancelled details are only allowed when status is cancelled');
  }
});

export default mongoose.model('DeferredCharge', deferredChargeSchema);
