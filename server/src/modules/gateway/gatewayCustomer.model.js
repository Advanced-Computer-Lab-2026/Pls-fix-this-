// Model: the Stripe customer that holds a student's saved cards. The cards themselves live on
// Stripe (only Stripe sees card numbers); this links the student to them.
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';

const gatewayCustomerSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: USER_MODEL, required: true, unique: true },
    stripeCustomerId: { type: String, required: true, unique: true },
    // Whether the sandbox starter cards have been saved to this customer
    starterCardsIssued: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model('GatewayCustomer', gatewayCustomerSchema);
