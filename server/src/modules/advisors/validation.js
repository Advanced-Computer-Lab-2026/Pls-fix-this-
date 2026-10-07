const STAFF_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;

export class AdvisorError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function parseEmail(raw) {
  // Rejects objects/arrays such as { "$ne": "" }
  if (typeof raw !== 'string') throw new AdvisorError(400, 'Advisor GUC email is required');
  const email = raw.trim().toLowerCase();
  if (!STAFF_EMAIL.test(email)) throw new AdvisorError(400, 'Advisor email must end with @guc.edu.eg');
  return email;
}