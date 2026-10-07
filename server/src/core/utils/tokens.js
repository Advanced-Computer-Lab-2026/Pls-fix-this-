// Signs and verifies the JWTs behind a login session
import { createHash, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AppError } from '../errors/AppError.js';
import {
  authConfig,
  ACCESS_TTL_SECONDS,
  REFRESH_TTL_SECONDS,
  LEEWAY_SECONDS,
} from '../../config/auth.js';

const ALGORITHM = 'HS256';

function verify(token, secret) {
  try {
    return jwt.verify(token, secret, { algorithms: [ALGORITHM], clockTolerance: LEEWAY_SECONDS });
  } catch (err) {
    throw new AppError(401, err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token');
  }
}

// sid names the login session the token belongs to, so ending the session ends the token too
export function signAccessToken(userId, sessionId) {
  return jwt.sign({ sid: sessionId }, authConfig.accessSecret, {
    subject: userId,
    expiresIn: ACCESS_TTL_SECONDS,
    algorithm: ALGORITHM,
  });
}

export function verifyAccessToken(token) {
  return verify(token, authConfig.accessSecret);
}

export function signRefreshToken(userId) {
  const token = jwt.sign({}, authConfig.refreshSecret, {
    subject: userId,
    // Random id, so two tokens issued in the same second are never identical
    jwtid: randomUUID(),
    expiresIn: REFRESH_TTL_SECONDS,
    algorithm: ALGORITHM,
  });
  return { token, expiresAt: new Date(jwt.decode(token).exp * 1000) };
}

export function verifyRefreshToken(token) {
  return verify(token, authConfig.refreshSecret);
}

// Only this hash is stored, so a database leak does not expose usable refresh tokens
export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}
