// Google Calendar service: the only file that talks to Google (OAuth and the Calendar API).
// Uses Node's built-in fetch, so no Google SDK is needed. No GUC rules here.
import { AppError } from '../../core/errors/AppError.js';
import { googleConfig, isGoogleConfigured, GOOGLE_SCOPE } from '../../config/google.js';

const NOT_CONFIGURED = 'Google Calendar sync is not available right now';
const GOOGLE_FAILED = 'Google Calendar did not accept the request. Please try again later';

// The stored refresh token no longer works (revoked by the student, expired, or the app was
// removed from their Google account): the service asks the student to connect again
export class GoogleAuthRevokedError extends AppError {
  constructor() {
    super(409, 'Your Google account is no longer connected. Connect it again to sync');
  }
}

function assertConfigured() {
  if (!isGoogleConfigured()) {
    console.error('Google Calendar: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and CALENDAR_TOKEN_KEY must be set');
    throw new AppError(503, NOT_CONFIGURED);
  }
}

async function readJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// One call to Google. The cause is logged for developers; the client only learns it can retry.
async function call(url, { method = 'GET', accessToken, json, form, allow = [] } = {}) {
  const headers = { Accept: 'application/json' };
  let body;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  if (form !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  }

  let res;
  try {
    res = await fetch(url, { method, headers, body });
  } catch (err) {
    console.error(`Google Calendar: could not reach Google (${err.message})`);
    throw new AppError(502, GOOGLE_FAILED);
  }
  const data = await readJson(res);
  if (res.ok || allow.includes(res.status)) return { status: res.status, data };

  // invalid_grant: the refresh token or code is dead. A 401 with an access token: the grant was
  // revoked mid-sync. (A 401 from the token endpoint itself is a bad client secret: our fault.)
  if (data.error === 'invalid_grant' || (res.status === 401 && accessToken)) throw new GoogleAuthRevokedError();
  console.error(`Google Calendar: ${method} ${new URL(url).pathname} answered ${res.status}`, data.error ?? '');
  throw new AppError(502, GOOGLE_FAILED);
}

// --- OAuth ---

// The Google consent page. access_type=offline + prompt=consent make Google return a refresh token.
export function buildAuthUrl(state) {
  assertConfigured();
  const params = new URLSearchParams({
    client_id: googleConfig.clientId,
    redirect_uri: googleConfig.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${googleConfig.authUrl}?${params}`;
}

// The one-time code from the callback → { accessToken, refreshToken, scope }
export async function exchangeCode(code) {
  assertConfigured();
  const { data } = await call(`${googleConfig.oauthBaseUrl}/token`, {
    method: 'POST',
    form: {
      code,
      client_id: googleConfig.clientId,
      client_secret: googleConfig.clientSecret,
      redirect_uri: googleConfig.redirectUri,
      grant_type: 'authorization_code',
    },
  });
  return { accessToken: data.access_token, refreshToken: data.refresh_token ?? null, scope: data.scope ?? '' };
}

// A short-lived access token from the stored refresh token
export async function refreshAccessToken(refreshToken) {
  assertConfigured();
  const { data } = await call(`${googleConfig.oauthBaseUrl}/token`, {
    method: 'POST',
    form: {
      refresh_token: refreshToken,
      client_id: googleConfig.clientId,
      client_secret: googleConfig.clientSecret,
      grant_type: 'refresh_token',
    },
  });
  return data.access_token;
}

// Best effort: the student may already have removed the app from their Google account
export async function revokeToken(token) {
  try {
    await call(`${googleConfig.oauthBaseUrl}/revoke`, { method: 'POST', form: { token }, allow: [400] });
  } catch (err) {
    console.error(`Google Calendar: token revoke failed (${err.message})`);
  }
}

// --- Calendar API ---

const calendarUrl = (path) => `${googleConfig.calendarBaseUrl}${path}`;
const id = (value) => encodeURIComponent(value);

// Creates a secondary calendar and returns its id
export async function createCalendar(accessToken, { summary, description, timeZone }) {
  const { data } = await call(calendarUrl('/calendars'), {
    method: 'POST',
    accessToken,
    json: { summary, description, timeZone },
  });
  return data.id;
}

// False when the student deleted the calendar in Google
export async function calendarExists(accessToken, calendarId) {
  const { status } = await call(calendarUrl(`/calendars/${id(calendarId)}`), { accessToken, allow: [404, 410] });
  return status !== 404 && status !== 410;
}

// Creates one event (recurring when it has a recurrence) -> { id, htmlLink } (htmlLink opens it in
// Google Calendar)
export async function insertEvent(accessToken, calendarId, event) {
  const { data } = await call(calendarUrl(`/calendars/${id(calendarId)}/events`), {
    method: 'POST',
    accessToken,
    json: event,
  });
  return { id: data.id, htmlLink: data.htmlLink ?? null };
}

// The events of one calendar between two instants, each occurrence of a recurring event on its own,
// in start order. A calendar that no longer exists has none.
// privateExtendedProperty: only the events with this private property ("name=value")
export async function listEvents(accessToken, calendarId, { timeMin, timeMax, maxResults = 250, privateExtendedProperty }) {
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date(timeMin).toISOString(),
    timeMax: new Date(timeMax).toISOString(),
    maxResults: String(maxResults),
  });
  if (privateExtendedProperty) params.set('privateExtendedProperty', privateExtendedProperty);
  const { status, data } = await call(calendarUrl(`/calendars/${id(calendarId)}/events?${params}`), {
    accessToken,
    allow: [404, 410],
  });
  return status === 404 || status === 410 ? [] : data.items ?? [];
}

// Deleting a recurring event removes all of its occurrences. Already gone is fine.
export async function deleteEvent(accessToken, calendarId, eventId) {
  await call(calendarUrl(`/calendars/${id(calendarId)}/events/${id(eventId)}`), {
    method: 'DELETE',
    accessToken,
    allow: [404, 410],
  });
}
