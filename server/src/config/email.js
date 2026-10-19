// Email (Resend) settings. Env values are read on use, after dotenv has loaded.
// Both senders are on domains verified in Resend and share the one API key.
export const DEFAULT_AUTH_FROM = 'Advisely <no-reply@auth.guc-advisely.com>';
export const DEFAULT_NOTIFY_FROM = 'Advisely <no-reply@notify.guc-advisely.com>';

export const emailConfig = {
  // A Resend API key with sending access; it must never reach the frontend or git
  get apiKey() {
    return process.env.RESEND_API_KEY;
  },
  // The default sender, used for password-reset codes
  get from() {
    return process.env.EMAIL_FROM || DEFAULT_AUTH_FROM;
  },
  // The sender of notifications, e.g. an advisor being added to or removed from the system
  get notifyFrom() {
    return process.env.EMAIL_FROM_NOTIFY || DEFAULT_NOTIFY_FROM;
  },
};
