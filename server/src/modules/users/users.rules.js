// Rules: pure business functions with no database access

// What an administrator is shown of an account after activating or deactivating it
export function buildAccountStatus(user) {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    gucEmail: user.gucEmail,
    role: user.role,
    isActive: user.isActive,
  };
}

// What a user sees on their own profile. Every role gets the name, the email and the role; the
// rest is for students only. scheduleStatus is derived by the caller, it is not a stored field.
export function buildProfile(user, scheduleStatus) {
  const profile = { fullName: user.fullName, gucEmail: user.gucEmail, role: user.role };
  if (user.role !== 'student') return profile;

  // Only advising students have an advisor, so a normal student always gets null
  const advisor = user.studentType === 'advising' ? user.advisorId : null;
  return {
    ...profile,
    studentId: user.studentId,
    studentType: user.studentType,
    major: user.major,
    currentSemester: user.currentSemester,
    academicStanding: user.academicStanding,
    assignedAdvisor: advisor ? { fullName: advisor.fullName, gucEmail: advisor.gucEmail } : null,
    // Sprint 3: only while the advisor is on sick leave: who the temporary advisor covers for, until when
    ...(advisor && coverOf(user.advisorHistory) && { advisorCover: coverOf(user.advisorHistory) }),
    scheduleStatus,
  };
}

// The open temporary entry of an advisor history (a sick-leave cover), or null
export function coverOf(history = []) {
  const open = (history ?? []).find((entry) => !entry.to && entry.temporary);
  if (!open) return null;
  return {
    coverFor: open.coverFor?.fullName ? { fullName: open.coverFor.fullName, gucEmail: open.coverFor.gucEmail } : null,
    until: open.until ?? null,
  };
}
