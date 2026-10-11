// Email (Resend) settings. Env values are read on use, after dotenv has loaded.
export const emailConfig = {
  // A Resend API key with sending access; it must never reach the frontend or git
  get apiKey() {
    return process.env.RESEND_API_KEY;
  },
  // The sender, on a domain verified in Resend, e.g. "Advisely <no-reply@auth.good-patient.net>"
  get from() {
    return process.env.EMAIL_FROM || 'Advisely <no-reply@auth.good-patient.net>';
  },
};
