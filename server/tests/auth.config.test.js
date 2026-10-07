// Unit tests for the auth configuration: the startup check on the JWT secrets, cookie and CORS settings (no database)
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_TTL_SECONDS,
  LEEWAY_SECONDS,
  REFRESH_COOKIE,
  REFRESH_TTL_SECONDS,
  allowedOrigins,
  assertAuthConfig,
  authConfig,
  refreshCookieOptions,
} from '../src/config/auth.js';

const NAMES = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'NODE_ENV', 'CLIENT_ORIGIN'];
let saved;

// Each test sets exactly the variables it needs; whatever was there before is put back afterwards
beforeEach(() => {
  saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  for (const name of NAMES) delete process.env[name];
});

afterEach(() => {
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe('auth settings', () => {
  it('match the agreed lifetimes, leeway and cookie name', () => {
    assert.equal(ACCESS_TTL_SECONDS, 15 * 60);
    assert.equal(REFRESH_TTL_SECONDS, 7 * 24 * 60 * 60);
    assert.equal(LEEWAY_SECONDS, 60);
    assert.equal(REFRESH_COOKIE, 'refreshToken');
  });
});

describe('assertAuthConfig', () => {
  it('passes when the two secrets are set and different', () => {
    process.env.JWT_ACCESS_SECRET = 'access-secret-for-this-test';
    process.env.JWT_REFRESH_SECRET = 'refresh-secret-for-this-test';
    assert.doesNotThrow(() => assertAuthConfig());
    assert.equal(authConfig.accessSecret, 'access-secret-for-this-test');
    assert.equal(authConfig.refreshSecret, 'refresh-secret-for-this-test');
  });

  it('refuses to start when both secrets are the same', () => {
    process.env.JWT_ACCESS_SECRET = 'one-shared-secret';
    process.env.JWT_REFRESH_SECRET = 'one-shared-secret';
    assert.throws(() => assertAuthConfig(), /must be different/);
  });

  it('refuses to start when a secret is missing or empty', () => {
    process.env.JWT_REFRESH_SECRET = 'refresh-secret-for-this-test';
    assert.throws(() => assertAuthConfig(), /JWT_ACCESS_SECRET is not set/);

    process.env.JWT_ACCESS_SECRET = '';
    assert.throws(() => assertAuthConfig(), /JWT_ACCESS_SECRET is not set/);

    process.env.JWT_ACCESS_SECRET = 'access-secret-for-this-test';
    delete process.env.JWT_REFRESH_SECRET;
    assert.throws(() => assertAuthConfig(), /JWT_REFRESH_SECRET is not set/);
  });

  it('never puts a secret in its error message', () => {
    process.env.JWT_ACCESS_SECRET = 'one-shared-secret';
    process.env.JWT_REFRESH_SECRET = 'one-shared-secret';
    assert.throws(
      () => assertAuthConfig(),
      (err) => !err.message.includes('one-shared-secret')
    );
  });
});

describe('refreshCookieOptions', () => {
  it('scopes the cookie to /api/auth, hidden from scripts and never sent cross-site', () => {
    const { httpOnly, sameSite, path } = refreshCookieOptions();
    assert.deepEqual({ httpOnly, sameSite, path }, { httpOnly: true, sameSite: 'strict', path: '/api/auth' });
  });

  it('requires HTTPS only in production', () => {
    assert.equal(refreshCookieOptions().secure, false);
    process.env.NODE_ENV = 'development';
    assert.equal(refreshCookieOptions().secure, false);
    process.env.NODE_ENV = 'production';
    assert.equal(refreshCookieOptions().secure, true);
  });
});

describe('allowedOrigins', () => {
  it('allows every origin when CLIENT_ORIGIN is not set', () => {
    assert.equal(allowedOrigins(), true);
  });

  it('splits CLIENT_ORIGIN on commas and trims each origin', () => {
    process.env.CLIENT_ORIGIN = 'http://localhost:5173';
    assert.deepEqual(allowedOrigins(), ['http://localhost:5173']);
    process.env.CLIENT_ORIGIN = 'http://localhost:5173 , https://timeplex.example';
    assert.deepEqual(allowedOrigins(), ['http://localhost:5173', 'https://timeplex.example']);
  });
});
