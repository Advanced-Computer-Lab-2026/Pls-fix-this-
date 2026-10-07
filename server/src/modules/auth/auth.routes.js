// Routes: URL + middleware chain, calls the controller
import { Router } from 'express';
import * as controller from './auth.controller.js';
import {
  loginSchema,
  passwordResetRequestSchema,
  passwordResetVerifySchema,
  passwordResetConfirmSchema,
} from './auth.validation.js';
import { validate } from '../../core/middleware/validate.js';
import { auth } from '../../core/middleware/auth.js';
import { rateLimit } from '../../core/middleware/rateLimit.js';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  RESET_RATE_WINDOW_SECONDS,
  RESET_REQUESTS_PER_EMAIL,
  RESET_REQUESTS_PER_IP,
  RESET_VERIFICATIONS_PER_IP,
} from '../../config/auth.js';

const router = Router();

// The per-email limits apply to any email, whether or not it has an account
const byEmail = (req) => req.body.email;
const resendCooldown = rateLimit({
  windowSeconds: OTP_RESEND_COOLDOWN_SECONDS,
  limit: 1,
  key: byEmail,
  message: 'A code was requested moments ago. Wait a minute before requesting another',
});
const requestsPerEmail = rateLimit({
  windowSeconds: RESET_RATE_WINDOW_SECONDS,
  limit: RESET_REQUESTS_PER_EMAIL,
  key: byEmail,
  message: 'Too many codes requested for this email. Try again later',
});
const requestsPerIp = rateLimit({
  windowSeconds: RESET_RATE_WINDOW_SECONDS,
  limit: RESET_REQUESTS_PER_IP,
  message: 'Too many password reset requests. Try again later',
});
const verificationsPerIp = rateLimit({
  windowSeconds: RESET_RATE_WINDOW_SECONDS,
  limit: RESET_VERIFICATIONS_PER_IP,
  message: 'Too many attempts. Try again later',
});

router.post('/login', validate(loginSchema), controller.login);
// No body on these two: the refresh token is read from its cookie
router.post('/refresh', controller.refresh);
router.post('/logout', controller.logout);
router.get('/me', auth, controller.me);

// Password reset: request a code, exchange it for a reset token, then set the new password.
// validate runs first because the per-email limits count the cleaned-up email.
router.post(
  '/password-reset/request',
  validate(passwordResetRequestSchema),
  resendCooldown,
  requestsPerEmail,
  requestsPerIp,
  controller.requestPasswordReset
);
router.post(
  '/password-reset/verify',
  validate(passwordResetVerifySchema),
  verificationsPerIp,
  controller.verifyPasswordResetCode
);
router.post('/password-reset/confirm', validate(passwordResetConfirmSchema), controller.resetPassword);

export default router;
