// Service: connects a student's Google Calendar through OAuth and copies their processed schedule
// into it as weekly recurring events. Knows where data lives; the event shapes come from the rules,
// the HTTP calls from the shared Google Calendar service.
import { randomBytes } from 'node:crypto';
import CalendarConnection from './calendar-sync.model.js';
import { buildCalendarEvents, isStateExpired, callbackRedirect } from './calendar-sync.rules.js';
import * as google from '../../shared/services/googleCalendar.service.js';
import { getMyProcessedSchedule } from '../schedules/schedules.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { encrypt, decrypt } from '../../core/utils/crypto.js';
import { hashToken } from '../../core/utils/tokens.js';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';
import {
  googleConfig, UNIVERSITY_TIMEZONE, CALENDAR_NAME, OAUTH_STATE_TTL_MINUTES,
} from '../../config/google.js';

const PROVIDER = 'google';
const findConnection = (userId, select) => {
  const query = CalendarConnection.findOne({ user: userId, provider: PROVIDER });
  return select ? query.select(select) : query;
};
const lastSync = (connection, termId) =>
  connection?.syncs.find((sync) => String(sync.termId) === String(termId));

// Is my Google account connected, and when was this term last synced?
export async function getStatus(userId, termId) {
  const connection = await findConnection(userId, '+refreshTokenEnc').lean();
  const connected = Boolean(connection?.refreshTokenEnc);
  const sync = termId ? lastSync(connection, termId) : connection?.syncs.at(-1);
  return {
    provider: PROVIDER,
    connected,
    calendarName: CALENDAR_NAME,
    lastSyncedAt: connected ? sync?.syncedAt ?? null : null,
  };
}

// Step 1 of OAuth: a random state ties Google's answer to this student and blocks CSRF.
// Only its hash is stored, for a few minutes. Returns Google's consent page.
export async function startConnect(userId, termId) {
  await getTermById(termId); // 404 for an unknown term, before the student leaves the site
  const state = randomBytes(32).toString('base64url');
  const authUrl = google.buildAuthUrl(state); // 503 when Google is not configured

  await CalendarConnection.updateOne(
    { user: userId, provider: PROVIDER },
    {
      $set: {
        oauthStateHash: hashToken(state),
        oauthStateExpiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MINUTES * 60 * 1000),
        oauthTermId: termId,
      },
    },
    { upsert: true }
  );
  return { authUrl };
}

// Step 2 of OAuth (Google redirected the browser back): store the refresh token, then sync.
// Never throws: the student is in a browser redirect, so every outcome goes back to their
// schedule page as a query parameter instead of a raw JSON error.
export async function completeConnect({ code, state, error }) {
  const back = (details) => ({ redirectTo: callbackRedirect(googleConfig.clientUrl, details) });

  const connection = state
    ? await CalendarConnection.findOne({ provider: PROVIDER, oauthStateHash: hashToken(state) })
    : null;
  if (!connection || isStateExpired(connection.oauthStateExpiresAt)) {
    return back({ outcome: 'error', reason: 'The Google sign-in link expired. Please try again' });
  }

  // one use only
  const userId = connection.user;
  const termId = connection.oauthTermId;
  connection.oauthStateHash = undefined;
  connection.oauthStateExpiresAt = undefined;
  connection.oauthTermId = undefined;
  await connection.save();

  if (error || !code) {
    return back({ termId, outcome: 'error', reason: 'Google Calendar access was not allowed' });
  }

  try {
    const tokens = await google.exchangeCode(code);
    if (tokens.refreshToken) {
      await CalendarConnection.updateOne(
        { _id: connection._id },
        { $set: { refreshTokenEnc: encrypt(tokens.refreshToken, googleConfig.tokenKey) } }
      );
    }
    const sync = await syncSchedule(userId, termId, { accessToken: tokens.accessToken });
    return back({ termId: sync.termId, outcome: 'synced', events: sync.eventsCreated });
  } catch (err) {
    if (!(err instanceof AppError)) console.error('Google Calendar connect failed', err);
    const reason = err instanceof AppError ? err.message : 'Google Calendar sync failed. Please try again';
    return back({ termId, outcome: 'error', reason });
  }
}

// An access token for this connection, from the stored refresh token. A dead refresh token is
// dropped, so the student is asked to connect again.
async function accessTokenFor(connection) {
  if (!connection?.refreshTokenEnc) throw new ConflictError('Connect your Google account first');
  try {
    return await google.refreshAccessToken(decrypt(connection.refreshTokenEnc, googleConfig.tokenKey));
  } catch (err) {
    if (err instanceof google.GoogleAuthRevokedError || !(err instanceof AppError)) {
      await CalendarConnection.updateOne({ _id: connection._id }, { $unset: { refreshTokenEnc: 1 } });
      throw new google.GoogleAuthRevokedError();
    }
    throw err;
  }
}

// The app's own calendar in the student's account; created again if they deleted it
async function ensureCalendar(accessToken, connection) {
  if (connection.calendarId && await google.calendarExists(accessToken, connection.calendarId)) {
    return { calendarId: connection.calendarId, isNew: false };
  }
  const calendarId = await google.createCalendar(accessToken, {
    summary: CALENDAR_NAME,
    description: 'Your GUC weekly classes, kept in sync by the GUC scheduling system.',
    timeZone: UNIVERSITY_TIMEZONE,
  });
  return { calendarId, isNew: true };
}

// Copies the student's processed schedule of a term into Google Calendar: one weekly recurring
// event per class, from the first to the last teaching day, in the university timezone.
// Re-syncing replaces the events of the last sync, so nothing is duplicated.
// accessToken: passed right after consent; otherwise one is made from the stored refresh token.
export async function syncSchedule(userId, termId, { accessToken } = {}) {
  // 1. the processed schedule (403/404 if hidden, 409 if not processed) and its term's dates
  const schedule = await getMyProcessedSchedule({ id: String(userId), role: 'student' }, termId);
  const term = await getTermById(schedule.termId);
  const events = buildCalendarEvents(schedule.slots, term, {
    timeZone: UNIVERSITY_TIMEZONE,
    termId: schedule.termId,
  });

  // 2. a working Google token and the app's calendar
  const connection = await findConnection(userId, '+refreshTokenEnc');
  if (!connection) throw new ConflictError('Connect your Google account first');
  const token = accessToken ?? await accessTokenFor(connection);
  const { calendarId, isNew } = await ensureCalendar(token, connection);
  connection.calendarId = calendarId;

  // 3. remove the events of the last sync of this term (a new calendar has none)
  const previous = lastSync(connection, schedule.termId);
  if (previous && !isNew) {
    for (const eventId of previous.eventIds) await google.deleteEvent(token, calendarId, eventId);
  }

  // 4. create the new ones. Ids are saved even when Google fails halfway, so the next sync can
  //    clean up whatever was already created
  const eventIds = [];
  const syncedAt = new Date();
  const save = async () => {
    connection.syncs = [
      ...connection.syncs.filter((sync) => String(sync.termId) !== String(schedule.termId)),
      { termId: schedule.termId, eventIds, syncedAt },
    ];
    await connection.save();
  };
  try {
    for (const event of events) eventIds.push(await google.insertEvent(token, calendarId, event));
  } finally {
    await save();
  }

  return {
    provider: PROVIDER,
    termId: schedule.termId,
    termName: schedule.termName,
    calendarName: CALENDAR_NAME,
    eventsCreated: eventIds.length,
    timeZone: UNIVERSITY_TIMEZONE,
    syncedAt,
  };
}

// Disconnect: Google forgets the grant and the stored token is deleted. The events stay in the
// student's calendar; they can delete the "GUC Schedule" calendar themselves.
export async function disconnect(userId) {
  const connection = await findConnection(userId, '+refreshTokenEnc');
  if (!connection?.refreshTokenEnc) throw new NotFoundError('No Google account is connected');
  let refreshToken = null;
  try {
    refreshToken = decrypt(connection.refreshTokenEnc, googleConfig.tokenKey);
  } catch {
    // encrypted with an older key: nothing to revoke, the stored copy is deleted anyway
  }
  if (refreshToken) await google.revokeToken(refreshToken);
  await CalendarConnection.deleteOne({ _id: connection._id });
  return { message: 'Google Calendar disconnected' };
}
