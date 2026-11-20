// Model: a card issued by the sandbox bank and saved to a student's account. The gateway checks
// every card entered at checkout against these. The security code is kept only as a bcrypt hash.
import mongoose from 'mongoose';
import { integer, piasters, USER_MODEL } from '../../core/utils/schemaHelpers.js';

const { ObjectId } = mongoose.Schema.Types;

const gatewayCardSchema = new mongoose.Schema(
  {
    // The student the card is saved for
    holder: { type: ObjectId, ref: USER_MODEL, required: true },
    // Which of the starter cards this is (one of each per student)
    slot: integer({ required: true, min: 1 }),
    brand: { type: String, enum: ['visa', 'mastercard'], required: true },
    number: { type: String, required: true, unique: true, match: /^\d{12,19}$/ },
    holderName: { type: String, required: true, maxlength: 26 },
    expMonth: integer({ required: true, min: 1, max: 12 }),
    expYear: integer({ required: true, min: 2000, max: 2100 }),
    cvvHash: { type: String, required: true },
    // What the card can still spend
    balance: piasters({ required: true, min: 0 }),
    status: { type: String, enum: ['active', 'blocked'], default: 'active' },
  },
  { timestamps: true }
);

gatewayCardSchema.index({ holder: 1, slot: 1 }, { unique: true });

export default mongoose.model('GatewayCard', gatewayCardSchema);
