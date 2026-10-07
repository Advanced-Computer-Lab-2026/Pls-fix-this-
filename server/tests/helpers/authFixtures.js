// Test helper: seeds users and builds the requests, cookies and hand-signed tokens the auth tests need
import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../../src/app.js';
import User from '../../src/modules/users/user.model.js';
import RefreshToken from '../../src/modules/auth/refreshToken.model.js';
import { assertTestDb } from './testDb.js';

// The contract's own numbers, deliberately not imported from the app's config
export const ACCESS_TTL = 15 * 60;
export const REFRESH_TTL = 7 * 24 * 60 * 60;
export const COOKIE = 'refreshToken';
export const PASSWORD = 'Correct-Horse-42!';

const nowSeconds = () => Math.floor(Date.now() / 1000);

export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

let sequence = 0;

// Created through the model so the pre-save hook hashes the password; every call gets a unique email
export async function createUser(role, overrides = {}) {
  assertTestDb();
  sequence += 1;
  const student = role === 'student';
  return User.create({
    fullName: `Test ${role} ${sequence}`,
    gucEmail: `${role}.${sequence}@${student ? 'student.' : ''}guc.edu.eg`,
    role,
    password: PASSWORD,
    ...(student && {
      studentId: `61-${1000 + sequence}`,
      studentType: 'normal',
      faculty: 'MET',
      major: 'CSEN',
      currentSemester: 5,
      academicStanding: 'good_standing',
    }),
    ...overrides,
  });
}

// An update query on purpose: this is how an administrator's deactivation reaches the database
export async function updateUser(user, changes) {
  assertTestDb();
  await User.updateOne({ _id: user._id }, changes);
}

// The stored account including its password hash
export function storedUser(user) {
  assertTestDb();
  return User.findById(user._id).select('+password').lean();
}

// Every refresh-token row of a user (or of one session family), oldest first, exactly as stored
export function tokenRows(filter) {
  assertTestDb();
  return RefreshToken.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
}

// The stored row for a raw refresh token, found the way the app must find it: by SHA-256 hash
export function tokenRow(token) {
  assertTestDb();
  return RefreshToken.findOne({ tokenHash: sha256(token) }).lean();
}

// Every request goes through here, so the database guard runs before the app can write anything
export function api(target = app) {
  assertTestDb();
  return request(target);
}

export const withRefresh = (token) => `${COOKIE}=${token}`;

// The refresh cookie a response sets, as its value and lower-cased attributes; null when none is set
export function refreshCookie(res) {
  const header = (res.headers['set-cookie'] || []).find((cookie) => cookie.startsWith(`${COOKIE}=`));
  if (!header) return null;
  const [pair, ...rest] = header.split(';').map((part) => part.trim());
  const attributes = {};
  for (const part of rest) {
    const [name, ...value] = part.split('=');
    attributes[name.toLowerCase()] = value.length ? value.join('=') : true;
  }
  return { header, value: decodeURIComponent(pair.slice(COOKIE.length + 1)), attributes };
}

// When a cookie expires, in ms since the epoch, whichever of Max-Age and Expires it carries
export function cookieExpiry(cookie, setAt = Date.now()) {
  const maxAge = cookie.attributes['max-age'];
  return maxAge !== undefined ? setAt + Number(maxAge) * 1000 : Date.parse(cookie.attributes.expires);
}

// Logs in and returns both tokens; fails the calling test if the login itself does not succeed
export async function login(user, password = PASSWORD) {
  const res = await api().post('/api/auth/login').send({ email: user.gucEmail, password });
  assert.equal(res.status, 200, `login failed with ${res.status}: ${res.text}`);
  const cookie = refreshCookie(res);
  assert.ok(cookie, 'login did not set a refresh cookie');
  return { res, accessToken: res.body.accessToken, refreshToken: cookie.value };
}

export const me = (accessToken) => api().get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`);

export const refreshWith = (token) => api().post('/api/auth/refresh').set('Cookie', withRefresh(token));

export const logoutWith = (token) => api().post('/api/auth/logout').set('Cookie', withRefresh(token));

// An access token signed by hand. A negative expiresIn gives one that expired that many seconds ago.
// sid is the session it claims to belong to; the claim is left out when no sid is given.
export function signAccess(
  userId,
  { expiresIn = ACCESS_TTL, secret = process.env.JWT_ACCESS_SECRET, algorithm = 'HS256', sid } = {}
) {
  const exp = nowSeconds() + expiresIn;
  const claims = { sub: String(userId), ...(sid !== undefined && { sid }), iat: exp - ACCESS_TTL, exp };
  return jwt.sign(claims, secret, { algorithm });
}

// A live session with one stored token, for a hand-signed access token to belong to; returns its id
export async function startSession(user) {
  const family = randomUUID();
  await signRefresh(user, { family });
  return family;
}

// A refresh token signed by hand, with its row stored the way the app stores one unless store is false
export async function signRefresh(
  user,
  { expiresIn = REFRESH_TTL, secret = process.env.JWT_REFRESH_SECRET, family = randomUUID(), store = true } = {}
) {
  const exp = nowSeconds() + expiresIn;
  const token = jwt.sign({ sub: user.id, jti: randomUUID(), iat: exp - REFRESH_TTL, exp }, secret, {
    algorithm: 'HS256',
  });
  if (store) {
    assertTestDb();
    await RefreshToken.create({
      user: user._id,
      family,
      tokenHash: sha256(token),
      expiresAt: new Date(exp * 1000),
    });
  }
  return token;
}

// A token whose header says "alg: none" and that carries no signature at all
export function unsignedToken(userId) {
  const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const iat = nowSeconds();
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: String(userId), iat, exp: iat + ACCESS_TTL })}.`;
}

// Every key in a JSON value, at any depth
export function allKeys(value) {
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...allKeys(child)]);
}

// Every error response is JSON of the shape { message } and nothing else
export function assertError(res, status, message) {
  assert.equal(res.status, status, `expected ${status} but got ${res.status}: ${res.text}`);
  assert.match(res.headers['content-type'] ?? '', /^application\/json/);
  assert.deepEqual(Object.keys(res.body), ['message']);
  assert.equal(typeof res.body.message, 'string');
  assert.notEqual(res.body.message.trim(), '');
  if (message instanceof RegExp) assert.match(res.body.message, message);
  else if (message !== undefined) assert.equal(res.body.message, message);
}

// Runs fn with an environment variable set, then puts the old value back
export async function withEnv(name, value, fn) {
  const previous = process.env[name];
  process.env[name] = value;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
}
