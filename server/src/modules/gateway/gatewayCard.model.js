// Model: a test card saved to a student's account, so the card page can fill the form with it.
// The numbers are Stripe's public test cards (the same for every student); Stripe decides each one's
// answer. Nothing secret is stored: no security code, no balance.
import mongoose from 'mongoose';
import { integer, USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const gatewayCardSchema = new mongoose.Schema(
  {
    // The student the card is saved for
    holder: { type: ObjectId, ref: USER_MODEL, required: true },
    // Which of the starter cards this is (one of each per student)
    slot: integer({ required: true, min: 1 }),
    brand: { type: String, enum: ['visa', 'mastercard'], required: true },
    // Not unique: every student has the same Stripe test numbers. A database that still has the old
    // unique index number_1 needs `npm run migrate:gateway-cards` once.
    number: { type: String, required: true, match: /^\d{12,19}$/ },
    holderName: { type: String, required: true, maxlength: 26 },
    expMonth: integer({ required: true, min: 1, max: 12 }),
    expYear: integer({ required: true, min: 2000, max: 2100 }),
  },
  { timestamps: true }
);

gatewayCardSchema.index({ holder: 1, slot: 1 }, { unique: true });

export default mongoose.model('GatewayCard', gatewayCardSchema);
