// Token, cookie and CORS settings. Env values are read on use, after dotenv has loaded.
export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;
// A token is still accepted this long after it expires, to absorb clock drift
export const LEEWAY_SECONDS = 60;

export const REFRESH_COOKIE = 'refreshToken';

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
