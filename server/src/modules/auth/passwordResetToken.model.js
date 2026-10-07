// Model: proof that a user entered the emailed code, good for one password change; only a hash is kept
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';

const passwordResetTokenSchema = new mongoose.Schema(
  {
    // One row per user: verifying a newer code replaces the token an older code gave
    user: { type: mongoose.Schema.Types.ObjectId, ref: USER_MODEL, required: true, unique: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// MongoDB deletes expired rows about once a minute, so queries still have to check expiresAt
passwordResetTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('PasswordResetToken', passwordResetTokenSchema);
