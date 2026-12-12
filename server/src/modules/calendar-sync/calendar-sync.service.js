// Service: connects a student's Google Calendar through OAuth and copies their processed schedule
// into it as weekly recurring events. Knows where data lives; the event shapes come from the rules,
// the HTTP calls from the shared Google Calendar service.
import { randomBytes } from 'node:crypto';
import CalendarConnection from './calendar-sync.model.js';
import {
  buildCalendarEvents, isStateExpired, callbackRedirect, hasReadScope, isRangeTooLong, MAX_RANGE_DAYS,
  isEndAfterStart, toEventSummary, mergeEvents, buildOneOffEvent, eventKeysOf, addDays, SOURCE_ASSISTANT, MAX_EVENTS_AT_ONCE,
} from './calendar-sync.rules.js';
import * as google from '../../shared/services/googleCalendar.service.js';
import { getMyProcessedSchedule } from '../schedules/schedules.service.js';
import { getTermById } from '../academicTerms/academicTerms.service.js';
import { encrypt, decrypt } from '../../core/utils/crypto.js';
import { hashToken } from '../../core/utils/tokens.js';
import { cairoCalendarDate, isCalendarDate, startOfCairoDay, startOfNextCairoDay } from '../../core/utils/cairoDate.js';
import { AppError, ConflictError, NotFoundError } from '../../core/errors/AppError.js';
import {
  googleConfig, UNIVERSITY_TIMEZONE, CALENDAR_NAME, OAUTH_STATE_TTL_MINUTES, PRIMARY_CALENDAR,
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
    // Whether the assistant may read the student's calendars (an older connection must reconnect)
    canRead: connected && hasReadScope(connection.scope),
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
        { $set: { refreshTokenEnc: encrypt(tokens.refreshToken, googleConfig.tokenKey), scope: tokens.scope } }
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
    for (const event of events) eventIds.push((await google.insertEvent(token, calendarId, event)).id);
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

// ---------- The assistant: reading the student's calendars, adding one-time events ----------

const NOT_CONNECTED = 'Google Calendar is not connected. Connect it on the My schedule page first';
const NO_READ_ACCESS =
  'Google Calendar was connected before the assistant could read it. Reconnect it on the My schedule page (Disconnect, then Sync with Google) to allow that';

// The student's connection, ready to use: connected and, to read, with the read scope
async function readyConnection(userId, { needRead = false } = {}) {
  const connection = await findConnection(userId, '+refreshTokenEnc');
  if (!connection?.refreshTokenEnc) throw new ConflictError(NOT_CONNECTED);
  if (needRead && !hasReadScope(connection.scope)) throw new ConflictError(NO_READ_ACCESS);
  return connection;
}

function assertDate(value, label) {
  if (!isCalendarDate(value)) throw new AppError(400, `${label} must be a real date like 2026-12-15`);
}

// The student's Google events from one day to another (both included, Cairo days): their main
// calendar and the "GUC Schedule" calendar, as one list in start order.
// range: { from, to } as "YYYY-MM-DD" (checked with eventsRangeSchema)
export async function listMyEvents(userId, { from, to }) {
  assertDate(from, 'from');
  assertDate(to, 'to');
  if (to < from) throw new AppError(400, '"to" must be on or after "from"');
  if (isRangeTooLong(from, to)) throw new AppError(400, `Ask for at most ${MAX_RANGE_DAYS} days at a time`);

  const connection = await readyConnection(userId, { needRead: true });
  const token = await accessTokenFor(connection);
  const window = { timeMin: startOfCairoDay(from), timeMax: startOfNextCairoDay(to) };
  const calendars = [{ id: PRIMARY_CALENDAR, label: 'Main' }];
  if (connection.calendarId) calendars.push({ id: connection.calendarId, label: CALENDAR_NAME });

  const lists = await Promise.all(
    calendars.map(async ({ id, label }) =>
      (await google.listEvents(token, id, window)).map((event) => toEventSummary(event, label, UNIVERSITY_TIMEZONE))
    )
  );
  return { from, to, timeZone: UNIVERSITY_TIMEZONE, events: mergeEvents(lists) };
}

// Checks a one-time event before the student confirms it (nothing is sent to Google): connected,
// a real day that is not over, and an end after the start. -> { details } for the assistant's card
// input: { title, date, startTime, endTime, location?, notes? } (checked with newEventSchema)
export async function checkNewEvent(userId, input, now = new Date()) {
  assertDate(input.date, 'date');
  if (input.date < cairoCalendarDate(now)) throw new AppError(400, 'This day is already over: pick today or a later day');
  if (!isEndAfterStart(input.startTime, input.endTime)) throw new AppError(400, 'The end time must be after the start time');
  await readyConnection(userId);
  return {
    details: {
      title: input.title,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      ...(input.location ? { location: input.location } : {}),
      ...(input.notes ? { notes: input.notes } : {}),
      calendarName: CALENDAR_NAME,
      timeZone: UNIVERSITY_TIMEZONE,
    },
  };
}

// Adds a one-time event to the app's "GUC Schedule" calendar (created again if the student deleted
// it). It is not part of any term sync, so re-syncing the timetable never removes it.
// -> { eventId, htmlLink, calendarName }
export async function addEvent(userId, input, now = new Date()) {
  await checkNewEvent(userId, input, now);
  const connection = await readyConnection(userId);
  const token = await accessTokenFor(connection);
  const { calendarId } = await ensureCalendar(token, connection);
  if (connection.calendarId !== calendarId) {
    connection.calendarId = calendarId;
    await connection.save();
  }
  const { id, htmlLink } = await google.insertEvent(token, calendarId, buildOneOffEvent(input, { timeZone: UNIVERSITY_TIMEZONE }));
  return { eventId: id, htmlLink, calendarName: CALENDAR_NAME };
}

// Checks several one-time events before the student confirms them (nothing is sent to Google):
// connected, each a real day that is not over, and a timed one ending after it starts.
// events: [{ title, date, startTime?, endTime?, allDay?, location?, notes?, key? }], built by the
// server (e.g. from the exam timetable), never typed by the model -> { events, calendarName, timeZone }
export async function checkNewEvents(userId, events = [], now = new Date()) {
  if (!events.length) throw new AppError(400, 'There is nothing to add');
  if (events.length > MAX_EVENTS_AT_ONCE) throw new AppError(400, `Add at most ${MAX_EVENTS_AT_ONCE} events at a time`);
  const today = cairoCalendarDate(now);
  for (const event of events) {
    assertDate(event.date, 'date');
    if (event.date < today) throw new AppError(400, `${event.title} is on a day that is already over`);
    if (!event.allDay && !isEndAfterStart(event.startTime, event.endTime)) throw new AppError(400, `${event.title}: the end time must be after the start time`);
  }
  await readyConnection(userId);
  return { events, calendarName: CALENDAR_NAME, timeZone: UNIVERSITY_TIMEZONE };
}

// Adds several one-time events to the "GUC Schedule" calendar, skipping those already there: an
// event with a key that an earlier one of the assistant's events has (asking twice adds nothing
// twice, and pressing the button again after a failure halfway adds only what is missing).
// -> { added: [{ title, date, htmlLink }], skipped: [{ title, date }], calendarName, htmlLink }
export async function addEvents(userId, events = [], now = new Date()) {
  await checkNewEvents(userId, events, now);
  const connection = await readyConnection(userId);
  const token = await accessTokenFor(connection);
  const { calendarId, isNew } = await ensureCalendar(token, connection);
  if (connection.calendarId !== calendarId) {
    connection.calendarId = calendarId;
    await connection.save();
  }

  const days = events.map((event) => event.date).sort();
  const existing = isNew
    ? []
    : await google.listEvents(token, calendarId, {
      timeMin: startOfCairoDay(days[0]),
      timeMax: startOfNextCairoDay(addDays(days.at(-1), 1)),
      privateExtendedProperty: `source=${SOURCE_ASSISTANT}`,
    });
  const keys = eventKeysOf(existing);

  const added = [];
  const skipped = [];
  for (const event of events) {
    const brief = { title: event.title, date: event.date };
    if (event.key && keys.has(event.key)) {
      skipped.push(brief);
      continue;
    }
    const { htmlLink } = await google.insertEvent(token, calendarId, buildOneOffEvent(event, { timeZone: UNIVERSITY_TIMEZONE }));
    if (event.key) keys.add(event.key);
    added.push({ ...brief, htmlLink });
  }
  return { added, skipped, calendarName: CALENDAR_NAME, htmlLink: added[0]?.htmlLink ?? null };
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
