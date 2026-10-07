// Model: the one-time code emailed to a user; only a hash of the code is kept
import mongoose from 'mongoose';
import { integer } from '../../core/utils/schemaHelpers.js';

const otpSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    // What the code unlocks; resetting a password is the only purpose so far
    purpose: { type: String, enum: ['reset_password'], required: true },
    codeHash: { type: String, required: true },
    // Raised each time a code is submitted for this row, right or wrong
    attempts: integer({ default: 0 }),
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// One code per email and purpose: requesting a new code replaces the previous one
otpSchema.index({ email: 1, purpose: 1 }, { unique: true });

// MongoDB deletes expired rows about once a minute, so queries still have to check expiresAt
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('Otp', otpSchema);
