// Service: all business logic; the only file that uses the model
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import RefreshToken from './refreshToken.model.js';
import Otp from './otp.model.js';
import PasswordResetToken from './passwordResetToken.model.js';
import { refreshTokenStatus } from './auth.rules.js';
import { AppError, ForbiddenError } from '../../core/errors/AppError.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hashToken,
} from '../../core/utils/tokens.js';
import { otpConfig, RESET_TOKEN_TTL_SECONDS } from '../../config/auth.js';
import {
  findActiveUserByEmail,
  findUserByCredentials,
  findUserById,
  setPassword,
} from '../users/users.service.js';
import { sendOtpEmail } from '../../shared/services/email.service.js';

const RESET_PURPOSE = 'reset_password';
const OTP_BCRYPT_COST = 10;
// One message for a wrong, an expired, a used and a never-issued code, so it does not say which it was
const INVALID_CODE = 'Code expired or invalid';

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

  const family = randomUUID();
  const session = await issueSession(user, family);
  // A password reset ends the sessions that exist at the moment it saves the new password. One
  // that finished between the check above and this session being stored could not see it, so
  // the password is checked once more now that the session exists.
  if (!(await findUserByCredentials(email, password))) {
    await revokeFamily(family);
    throw new AppError(401, 'Invalid email or password');
  }
  return session;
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

// Password reset, step 1: emails a 6-digit code to the account. An unknown or deactivated email
// gets no code, and the caller gets the same answer either way.
export async function requestPasswordReset({ email }) {
  const user = await findActiveUserByEmail(email);
  if (!user) return;

  const code = String(randomInt(100000, 1000000));
  // Stored before the email goes out. A new request replaces the previous code and its attempts.
  await Otp.updateOne(
    { email, purpose: RESET_PURPOSE },
    {
      codeHash: await bcrypt.hash(code, OTP_BCRYPT_COST),
      attempts: 0,
      expiresAt: new Date(Date.now() + otpConfig.ttlMinutes * 60 * 1000),
    },
    { upsert: true }
  );
  
  await sendOtpEmail(email, code);
}

// Password reset, step 2: exchanges the emailed code for a reset token
export async function verifyPasswordResetCode({ email, code }) {
  const pending = { email, purpose: RESET_PURPOSE, expiresAt: { $gt: new Date() } };
  // The attempt is counted by the same query that finds the code, so guesses sent at the same
  // moment cannot get past the limit
  const otp = await Otp.findOneAndUpdate(
    { ...pending, attempts: { $lt: otpConfig.maxAttempts } },
    { $inc: { attempts: 1 } }
  );
  if (!otp) {
    // A code that is out of attempts can never pass the query above again; only a newly requested
    // one can work. It is left to expire instead of being deleted here, because a correct
    // submission that took the last attempt a moment ago may still be about to use it.
    const spent = await Otp.exists(pending);
    if (spent) throw new AppError(429, 'Too many incorrect attempts. Request a new code');
    throw new AppError(400, INVALID_CODE);
  }
  if (!(await bcrypt.compare(code, otp.codeHash))) throw new AppError(400, INVALID_CODE);

  // Deleting it is what makes the code single-use: of two correct submissions sent at the same
  // moment, only one finds it there to delete
  const { deletedCount } = await Otp.deleteOne({ _id: otp._id, codeHash: otp.codeHash });
  const user = deletedCount ? await findActiveUserByEmail(email) : null;
  if (!user) throw new AppError(400, INVALID_CODE);

  const resetToken = randomBytes(32).toString('hex');
  await PasswordResetToken.updateOne(
    { user: user._id },
    {
      tokenHash: hashToken(resetToken),
      expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_SECONDS * 1000),
    },
    { upsert: true }
  );
  return { resetToken };
}

// Password reset, step 3: saves the new password
export async function resetPassword({ resetToken, newPassword }) {
  // Deleted by the same query that finds it, so a token can never be spent twice
  const record = await PasswordResetToken.findOneAndDelete({
    tokenHash: hashToken(resetToken),
    expiresAt: { $gt: new Date() },
  });
  if (!record || !(await setPassword(record.user, newPassword))) {
    throw new AppError(400, 'Reset token expired or invalid');
  }
  // Every session of the account is ended, so anyone who knew the old password is logged out
  await RefreshToken.updateMany({ user: record.user, revokedAt: null }, { revokedAt: new Date() });
}
