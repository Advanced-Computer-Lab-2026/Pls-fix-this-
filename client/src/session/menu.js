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
  // Teams 3 and 4 (docs/UI_PLAN_TEAMS_3_4.md, "Menu additions")
  terms: { to: '/admin/terms', label: 'Terms', icon: 'terms' },
  courses: { to: '/admin/courses', label: 'Courses', icon: 'courses' },
  offerings: { to: '/admin/offerings', label: 'Offerings', icon: 'offerings' },
  templates: { to: '/templates', label: 'Templates', icon: 'templates' },
  assign: { to: '/templates/assign', label: 'Assign students', icon: 'assign' },
  schedule: { to: '/schedule', label: 'My schedule', icon: 'terms' },
  myCourses: { to: '/schedule/courses', label: 'My courses', icon: 'courses' },
  swapGroups: { to: '/schedule/swap-groups', label: 'Swap groups', icon: 'swap' },
  // Team 5 (docs/UI_PLAN_TEAM_5.md, "Menu additions")
  advising: { to: '/advising', label: 'Advising students', icon: 'students' },
  academicHistory: { to: '/academic-history', label: 'Academic history', icon: 'history' },
  transcript: { to: '/transcript', label: 'Transcript', icon: 'transcript' },
  preferences: { to: '/preferences', label: 'Preferences', icon: 'preferences' },
  // Team 1: Financial records (reqs 98-101, 127)
  financialRecords: { to: '/financial-records', label: 'Financial records', icon: 'wallet' },
};

// Team 4's student entries come after the existing ones, so a student still lands on the same
// page after login (homeFor takes the first entry)
const MENUS = {
  student: ['profile', 'schedule', 'myCourses', 'swapGroups'],
  advisingStudent: [
    'profile',
    'wallet',
    'myAdvisor',
    'schedule',
    'myCourses',
    'academicHistory',
    'transcript',
    'preferences',
  ],
  advisor: ['advising', 'profile'],
  coordinator: ['students', 'advisors', 'templates', 'assign', 'financialRecords', 'profile'],
  administrator: ['students', 'accounts', 'terms', 'courses', 'offerings', 'templates', 'financialRecords', 'profile'],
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
