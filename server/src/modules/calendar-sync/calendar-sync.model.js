// Model: a student's link to their Google Calendar. OAuth only: there is no password field, and
// the refresh token is stored encrypted. Short-lived access tokens are never stored.
import mongoose from 'mongoose';

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;

export const PROVIDERS = ['google'];

// The events created by the last sync of one term, so a re-sync can replace them
const termSyncSchema = new Schema(
  {
    termId: { type: ObjectId, ref: 'AcademicTerm', required: true },
    eventIds: { type: [String], default: [] },
    syncedAt: { type: Date, required: true },
  },
  { _id: false }
);

const calendarConnectionSchema = new Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: PROVIDERS, default: 'google', required: true },

    // AES-256-GCM ciphertext; never sent to any client
    refreshTokenEnc: { type: String, select: false },
    // The scopes Google granted, space-separated. Connections made before the assistant could read
    // calendars have none and are asked to reconnect for that (rules hasReadScope).
    scope: { type: String },
    // The secondary calendar the app created in the student's account
    calendarId: { type: String },

    // A consent in progress: only the SHA-256 of the random state is kept, for 10 minutes
    oauthStateHash: { type: String },
    oauthStateExpiresAt: { type: Date },
    oauthTermId: { type: ObjectId, ref: 'AcademicTerm' },

    syncs: { type: [termSyncSchema], default: [] },
  },
  { timestamps: true }
);

calendarConnectionSchema.index({ user: 1, provider: 1 }, { unique: true });
calendarConnectionSchema.index({ oauthStateHash: 1 }, { sparse: true });

export default mongoose.models.CalendarConnection
  || mongoose.model('CalendarConnection', calendarConnectionSchema, 'calendarConnections');
