// Controller: reads the request, calls the service, sends the response
import * as service from './auth.service.js';
import { asyncHandler } from '../../core/utils/asyncHandler.js';
import { REFRESH_COOKIE, refreshCookieOptions } from '../../config/auth.js';

// The access token goes in the body; the refresh token only ever travels in its httpOnly cookie
function sendSession(res, { accessToken, refreshToken, refreshExpiresAt, user }) {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...refreshCookieOptions(), expires: refreshExpiresAt });
  res.json({ accessToken, user });
}

export const login = asyncHandler(async (req, res) => {
  sendSession(res, await service.login(req.body));
});

export const refresh = asyncHandler(async (req, res) => {
  sendSession(res, await service.refresh(req.cookies[REFRESH_COOKIE]));
});

export const logout = asyncHandler(async (req, res) => {
  await service.logout(req.cookies[REFRESH_COOKIE]);
  res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
  res.status(204).end();
});

export const me = (req, res) => {
  res.json({ user: req.user });
};
