// Rules: pure business functions with no database access

// Students use @student.guc.edu.eg; advisors, coordinators and administrators use @guc.edu.eg
export const GUC_EMAIL = /^[^\s@]+@(student\.)?guc\.edu\.eg$/;

// The code emailed for a password reset
export const OTP_CODE = /^[0-9]{6}$/;

// Login accepts the same maximum, so a password that can be set can always be typed in again.
// The maximum is counted in bytes, not characters: bcrypt reads only the first 72 bytes of a
// password, so a longer one would also be accepted with a different ending.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

// A new password needs one character from each group. The names are the wording of the
// validation error: "newPassword" must contain a digit
export const PASSWORD_REQUIREMENTS = [
  { name: 'an uppercase letter', pattern: /[A-Z]/ },
  { name: 'a lowercase letter', pattern: /[a-z]/ },
  { name: 'a digit', pattern: /[0-9]/ },
  // Anything that is not a letter, a digit or whitespace
  { name: 'a special character', pattern: /[^A-Za-z0-9\s]/ },
];

// Derived from the timestamps, never stored
export function refreshTokenStatus(token) {
  if (token.revokedAt) return 'revoked';
  if (token.usedAt) return 'used';
  return 'active';
}
