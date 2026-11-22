// server/src/modules/deferredcharges/deferredCharge.model.js
const mongoose = require('mongoose');

const DeferredChargeSchema = new mongoose.Schema(
  {
    reference: {
      type: String,
      required: true,
      unique: true,
    },
    financialRecord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'FinancialRecord',
      required: true,
      unique: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    installmentLabel: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['pending', 'billed', 'cancelled'],
      default: 'pending',
    },
    cancelled: {
      at: Date,
      by: {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        name: String,
        email: String,
        role: String,
      },
      reason: String,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('DeferredCharge', DeferredChargeSchema);
