// Model: one row per refresh token issued; only a hash of the token is kept
import mongoose from 'mongoose';
import { USER_MODEL } from '../../core/utils/schemaHelpers.js';

const refreshTokenSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: USER_MODEL, required: true },
    // Shared by every token descended from one login, so the whole session can be revoked at once
    family: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    // Set when the token is exchanged for a new one
    usedAt: Date,
    // Set on logout, or when an already-used token is presented again
    revokedAt: Date,
  },
  { timestamps: true }
);

// Checked on every protected request: is any token of this session revoked?
refreshTokenSchema.index({ family: 1, revokedAt: 1 });

// MongoDB deletes rows an hour after they expire; the slack covers the verification leeway
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 60 * 60 });

export default mongoose.model('RefreshToken', refreshTokenSchema);
