// Model: the bill for one approved extra-hours request
import mongoose from 'mongoose';
import {
  integer,
  piasters,
  actorSnapshotSchema,
  USER_MODEL,
  COURSE_MODEL,
  EXTRA_HOURS_REQUEST_MODEL,
} from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const STATUSES = [
  'awaiting_payment_choice',
  'awaiting_payment',
  'paid',
  'deferred',
  'refunded',
  'deferred_cancelled',
];

// Prices are frozen at approval time
const itemSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: COURSE_MODEL, required: true },
    courseCode: String,
    creditHours: integer({ required: true, min: 1 }),
    pricePerHour: piasters({ required: true, min: 0 }),
    subtotal: piasters({ required: true, min: 0 }),
  },
  { _id: false }
);

const statusChangeSchema = new mongoose.Schema(
  {
    from: { type: String, enum: [...STATUSES, null], default: null },
    to: { type: String, enum: STATUSES, required: true },
    at: { type: Date, default: Date.now },
    actor: actorSnapshotSchema,
    note: String,
  },
  { _id: false }
);

const financialRecordSchema = new mongoose.Schema(
  {
    reference: { type: String, required: true, unique: true },
    extraHoursRequest: {
      type: ObjectId,
      ref: EXTRA_HOURS_REQUEST_MODEL,
      required: true,
      unique: true,
    },
    student: { type: ObjectId, ref: USER_MODEL, required: true },
    items: [itemSchema],
    totalAmount: piasters({ required: true, min: 0 }),
    settlementOption: {
      type: String,
      enum: ['pay_now', 'next_installment', null],
      default: null,
    },
    status: { type: String, enum: STATUSES, default: 'awaiting_payment_choice' },
    // Added to and never overwritten
    statusHistory: [statusChangeSchema],
  },
  { timestamps: true }
);

financialRecordSchema.index({ student: 1, createdAt: -1 });
financialRecordSchema.index({ status: 1, settlementOption: 1, createdAt: -1 });

financialRecordSchema.pre('validate', function () {
  this.items.forEach((item, i) => {
    if (item.subtotal !== item.creditHours * item.pricePerHour) {
      this.invalidate(`items.${i}.subtotal`, 'subtotal must equal creditHours × pricePerHour');
    }
  });
  const itemsTotal = this.items.reduce((sum, item) => sum + item.subtotal, 0);
  if (this.totalAmount !== itemsTotal) {
    this.invalidate('totalAmount', 'totalAmount must equal the sum of the item subtotals');
  }
  if (this.status !== 'awaiting_payment_choice' && this.settlementOption == null) {
    this.invalidate(
      'settlementOption',
      'settlementOption must be set once status leaves awaiting_payment_choice'
    );
  }
});

export default mongoose.model('FinancialRecord', financialRecordSchema);
