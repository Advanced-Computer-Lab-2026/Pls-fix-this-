// The same rules the API checks (server/src/modules/auth/auth.rules.js), so the form can say
// what is wrong before sending. The API still has the final word.

// Students use @student.guc.edu.eg; advisors, coordinators and administrators use @guc.edu.eg
export const GUC_EMAIL = /^[^\s@]+@(student\.)?guc\.edu\.eg$/;
export const GUC_EMAIL_MESSAGE = 'Use your GUC email, ending in @guc.edu.eg or @student.guc.edu.eg';

export const OTP_CODE = /^[0-9]{6}$/;

export function isGucEmail(email) {
  return GUC_EMAIL.test(email.trim().toLowerCase());
}

export const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { id: 'upper', label: 'An uppercase letter', test: (pw) => /[A-Z]/.test(pw) },
  { id: 'lower', label: 'A lowercase letter', test: (pw) => /[a-z]/.test(pw) },
  { id: 'digit', label: 'A digit', test: (pw) => /[0-9]/.test(pw) },
  // Anything that is not a letter, a digit or whitespace
  { id: 'special', label: 'A special character', test: (pw) => /[^A-Za-z0-9\s]/.test(pw) },
];

// [{ id, label, met }] for the live checklist
export function checkPassword(password) {
  return PASSWORD_RULES.map(({ id, label, test }) => ({ id, label, met: test(password) }));
}
