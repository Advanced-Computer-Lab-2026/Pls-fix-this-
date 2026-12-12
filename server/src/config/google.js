// Google OAuth + Calendar settings. Env values are read on use, after dotenv has loaded.
// The client secret and the token key must never reach the frontend or git.

// GUC is in Cairo: every calendar event is created in this timezone, so Google applies the
// university's clock (including daylight saving) whatever timezone the student's account uses
export const UNIVERSITY_TIMEZONE = 'Africa/Cairo';

// The name of the calendar the app creates in the student's Google account
export const CALENDAR_NAME = 'GUC Schedule';

// Least privilege, two scopes:
// - app.created: the app creates its own secondary calendar ("GUC Schedule") and manages the events
//   on it (the weekly classes, and the events the assistant adds once the student confirms);
// - events.readonly: the assistant can read the events of the student's own calendars, to answer
//   "what's on my calendar?" or "am I free on Tuesday?". It can never change or delete them.
// The app never sees a password.
export const APP_CREATED_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
export const EVENTS_READ_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
export const GOOGLE_SCOPES = [APP_CREATED_SCOPE, EVENTS_READ_SCOPE];
export const GOOGLE_SCOPE = GOOGLE_SCOPES.join(' ');

// The student's main Google calendar (Google's alias for it)
export const PRIMARY_CALENDAR = 'primary';

// How long the student has to finish the Google consent screen
export const OAUTH_STATE_TTL_MINUTES = 10;

const trimSlash = (url) => url.replace(/\/+$/, '');

export const googleConfig = {
  get clientId() {
    return process.env.GOOGLE_CLIENT_ID;
  },
  get clientSecret() {
    return process.env.GOOGLE_CLIENT_SECRET;
  },
  // Must match one of the "Authorized redirect URIs" of the OAuth client in Google Cloud
  get redirectUri() {
    return process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5173/api/calendar/google/callback';
  },
  // 32 bytes as 64 hex characters; encrypts the stored refresh tokens
  get tokenKey() {
    return process.env.CALENDAR_TOKEN_KEY;
  },
  // The frontend the callback sends the student back to
  get clientUrl() {
    return trimSlash(process.env.CLIENT_URL || 'http://localhost:5173');
  },
  // Overridable so tests can point at a local mock instead of Google
  get authUrl() {
    return process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
  },
  get oauthBaseUrl() {
    return trimSlash(process.env.GOOGLE_OAUTH_BASE_URL || 'https://oauth2.googleapis.com');
  },
  get calendarBaseUrl() {
    return trimSlash(process.env.GOOGLE_CALENDAR_BASE_URL || 'https://www.googleapis.com/calendar/v3');
  },
};

// True when the server can talk to Google at all
export function isGoogleConfigured() {
  const { clientId, clientSecret, tokenKey } = googleConfig;
  return Boolean(clientId && clientSecret && /^[0-9a-f]{64}$/i.test(tokenKey ?? ''));
}
