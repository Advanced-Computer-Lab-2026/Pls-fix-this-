// Rules: pure business functions with no database access

// Students use @student.guc.edu.eg; advisors, coordinators and administrators use @guc.edu.eg
export const GUC_EMAIL = /^[^\s@]+@(student\.)?guc\.edu\.eg$/;

// Derived from the timestamps, never stored
export function refreshTokenStatus(token) {
  if (token.revokedAt) return 'revoked';
  if (token.usedAt) return 'used';
  return 'active';
}
