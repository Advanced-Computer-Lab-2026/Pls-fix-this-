// Token, cookie and CORS settings. Env values are read on use, after dotenv has loaded.
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
// A token is still accepted this long after it expires, to absorb clock drift
export const LEEWAY_SECONDS = 60;

export const REFRESH_COOKIE = 'refreshToken';

// Password reset: a code is emailed, then exchanged for a reset token that allows one new password
export const OTP_RESEND_COOLDOWN_SECONDS = 60;
export const RESET_TOKEN_TTL_SECONDS = 10 * 60;
// How many calls are allowed per RESET_RATE_WINDOW_SECONDS. The per-IP limits are loose on purpose:
// everyone on the campus network shares a few addresses.
export const RESET_RATE_WINDOW_SECONDS = 15 * 60;
export const RESET_REQUESTS_PER_EMAIL = 3;
export const RESET_REQUESTS_PER_IP = 20;
export const RESET_VERIFICATIONS_PER_IP = 50;

// A positive number from the environment, or the fallback when it is unset or not one
function positive(name, fallback) {
  const value = Number(process.env[name]);
  return value > 0 ? value : fallback;
}

export const otpConfig = {
  // How long an emailed code can be used
  get ttlMinutes() {
    return positive('OTP_TTL_MINUTES', 10);
  },
  // How many times a code can be tried before a new one has to be requested
  get maxAttempts() {
    return positive('OTP_MAX_ATTEMPTS', 5);
  },
};

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const authConfig = {
  get accessSecret() {
    return required('JWT_ACCESS_SECRET');
  },
  get refreshSecret() {
    return required('JWT_REFRESH_SECRET');
  },
};

// Separate secrets are what stop a refresh token from being accepted as an access token
export function assertAuthConfig() {
  if (authConfig.accessSecret === authConfig.refreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different');
  }
}

// httpOnly keeps the token away from page scripts; the path limits it to the auth endpoints
export function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth',
  };
}

// CLIENT_ORIGIN is a comma-separated list; when unset every origin is allowed (development)
export function allowedOrigins() {
  const origins = process.env.CLIENT_ORIGIN;
  return origins ? origins.split(',').map((origin) => origin.trim()) : true;
}
