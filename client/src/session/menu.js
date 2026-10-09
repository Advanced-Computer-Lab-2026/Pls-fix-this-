// Which pages each role sees in the sidebar (UI plan, "Roles and menu").
// Pure: role and studentType in, menu out.

const ITEMS = {
  students: { to: '/students', label: 'Students', icon: 'students' },
  advisors: { to: '/advisors', label: 'Advisors', icon: 'advisors' },
  accounts: { to: '/admin/accounts', label: 'Accounts', icon: 'accounts' },
  profile: { to: '/profile', label: 'Profile', icon: 'profile' },
  notifications: { to: '/notifications', label: 'Notifications', icon: 'notifications' },
  wallet: { to: '/wallet', label: 'Wallet', icon: 'wallet' },
  myAdvisor: { to: '/my-advisor', label: 'My advisor', icon: 'advisor' },
};

const MENUS = {
  student: ['profile', 'notifications'],
  advisingStudent: ['profile', 'notifications', 'wallet', 'myAdvisor'],
  advisor: ['profile', 'notifications'],
  coordinator: ['students', 'advisors', 'profile', 'notifications'],
  administrator: ['students', 'accounts', 'profile', 'notifications'],
};

export function menuFor(role, studentType) {
  const key = role === 'student' && studentType === 'advising' ? 'advisingStudent' : role;
  return (MENUS[key] ?? []).map((id) => ({ id, ...ITEMS[id], testId: `nav-${id}` }));
}

// Where a role lands after login, and where it is sent when it opens a page it may not see
export function homeFor(role, studentType) {
  return menuFor(role, studentType)[0]?.to ?? '/login';
}

export const ROLE_LABELS = {
  student: 'Student',
  advisor: 'Advisor',
  coordinator: 'Coordinator',
  administrator: 'Administrator',
};
