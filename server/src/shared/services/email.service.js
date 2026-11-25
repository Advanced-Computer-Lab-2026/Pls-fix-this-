// Email service: the only file that talks to Resend. Any module can call it to send an email.
import { Resend } from 'resend';
import { AppError } from '../../core/errors/AppError.js';
import { emailConfig } from '../../config/email.js';
import { otpConfig } from '../../config/auth.js';
import { otpEmail } from '../emails/otpEmail.js';

// The cause is logged for the developers; the client only learns that it can try again
const SEND_FAILED = 'We could not send the email. Please try again later';

// Sends one email and returns Resend's id for it. Throws a 503 if it could not be sent.
export async function sendEmail({
  to,
  subject,
  html,
  text,
  tags,
  idempotencyKey,
  from: fromOverride,
}) {
  const { apiKey, from: defaultFrom } = emailConfig;
  const from = fromOverride || defaultFrom;

  if (!apiKey || !from) {
    console.error('Email not sent: RESEND_API_KEY and EMAIL_FROM must be set');
    throw new AppError(503, SEND_FAILED);
  }

  const { data, error } = await new Resend(apiKey).emails.send(
    { from, to, subject, html, text, tags },
    { idempotencyKey }
  );

  if (error) {
    console.error(`Email not sent (${error.name}): ${error.message}`);
    throw new AppError(503, SEND_FAILED);
  }

  console.log(`Email sent, Resend id ${data.id}`);
  return data.id;
}

// A notification email (not a login code): sent from EMAIL_FROM_NOTIFY. Same input and result as sendEmail.
export function sendNotificationEmail(email) {
  if (!emailConfig.notifyFrom) {
    console.error('Notification email not sent: EMAIL_FROM_NOTIFY must be set');
    throw new AppError(503, SEND_FAILED);
  }
  return sendEmail({ ...email, from: emailConfig.notifyFrom });
}

// The code is passed straight to the template and is never logged
export function sendOtpEmail(to, code) {
  return sendEmail({
    to,
    ...otpEmail({ code, ttlMinutes: otpConfig.ttlMinutes }),
    tags: [{ name: 'category', value: 'password_reset' }],
  });
}
