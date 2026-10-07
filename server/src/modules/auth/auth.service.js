// Service: all business logic; the only file that uses the model
import { randomUUID } from 'node:crypto';
import RefreshToken from './refreshToken.model.js';
import { refreshTokenStatus } from './auth.rules.js';
import { AppError, ForbiddenError } from '../../core/errors/AppError.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
} from '../../core/utils/tokens.js';
import { findUserByCredentials, findUserById } from '../users/users.service.js';

// The shape of req.user, also returned to the client on login and refresh
function sessionUser(user) {
  return { id: user._id.toString(), name: user.fullName, email: user.gucEmail, role: user.role };
}

async function issueSession(user, family = randomUUID()) {
  const userId = user._id.toString();
  const { token: refreshToken, expiresAt } = signRefreshToken(userId);
  await RefreshToken.create({
    user: user._id,
    family,
    tokenHash: hashToken(refreshToken),
    expiresAt,
  });
  return {
    accessToken: signAccessToken(userId, family),
    refreshToken,
    refreshExpiresAt: expiresAt,
    user: sessionUser(user),
  };
}

function revokeFamily(family) {
  return RefreshToken.updateMany({ family, revokedAt: null }, { revokedAt: new Date() });
}

// A session is live while it has tokens and none of them is revoked. A token created while its
// session was being revoked is not marked itself, so one revoked token condemns the whole family.
// Sorting puts a revoked token first, which lets a single indexed lookup answer both questions.
async function isSessionLive(family) {
  const token = await RefreshToken.findOne({ family }).sort({ revokedAt: -1 }).lean();
  return Boolean(token) && refreshTokenStatus(token) !== 'revoked';
}

export async function login({ email, password }) {
  const user = await findUserByCredentials(email, password);
  if (!user) throw new AppError(401, 'Invalid email or password');
  // Checked after the password, so only the account's owner learns it is deactivated
  if (!user.isActive) throw new ForbiddenError('Account is deactivated');
  return issueSession(user);
}

// Exchanges a refresh token for a new access token and a new refresh token
export async function refresh(token) {
  if (typeof token !== 'string') throw new AppError(401, 'Not authenticated');
  verifyRefreshToken(token);

  // Marking the token used in the same query means two simultaneous refreshes cannot both succeed
  const tokenHash = hashToken(token);
  const record = await RefreshToken.findOneAndUpdate(
    { tokenHash, usedAt: null, revokedAt: null },
    { usedAt: new Date() }
  );
  if (!record) {
    // An already-used token is being replayed: treat it as stolen and end that whole session
    const replayed = await RefreshToken.findOne({ tokenHash });
    if (replayed && refreshTokenStatus(replayed) === 'used') await revokeFamily(replayed.family);
    throw new AppError(401, 'Invalid token');
  }
  if (!(await isSessionLive(record.family))) {
    await revokeFamily(record.family);
    throw new AppError(401, 'Invalid token');
  }

  const user = await findUserById(record.user);
  if (!user || !user.isActive) {
    await revokeFamily(record.family);
    throw new ForbiddenError('Account is deactivated');
  }
  return issueSession(user, record.family);
}

// Ends the session the refresh token belongs to; an unknown or missing token is a no-op
export async function logout(token) {
  if (typeof token !== 'string') return;
  const record = await RefreshToken.findOne({ tokenHash: hashToken(token) });
  if (record) await revokeFamily(record.family);
}

// Called by the auth middleware on every protected request. The session and the account are
// looked up each time, so a logout, deactivation or role change takes effect immediately,
// not when the token expires.
export async function authenticate(accessToken) {
  if (!accessToken) throw new AppError(401, 'Not authenticated');
  const { sub, sid } = verifyAccessToken(accessToken);
  if (typeof sid !== 'string') throw new AppError(401, 'Invalid token');
  const [live, user] = await Promise.all([isSessionLive(sid), findUserById(sub)]);
  if (!live || !user || !user.isActive) throw new AppError(401, 'Not authenticated');
  return sessionUser(user);
}
