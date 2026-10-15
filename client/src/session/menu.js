// Which pages each role sees in the sidebar (UI plan, "Roles and menu").
// Pure: role and studentType in, menu out.

// section: the heading the entry sits under in the sidebar, and the first breadcrumb
const ITEMS = {
  // Every role's landing page; it has no section heading of its own
  home: { to: '/home', label: 'Home', icon: 'home', section: null },
  students: { to: '/students', label: 'Students', icon: 'students', section: 'People' },
  advisors: { to: '/advisors', label: 'Advisors', icon: 'advisors', section: 'People' },
  accounts: { to: '/admin/accounts', label: 'Accounts', icon: 'accounts', section: 'People' },
  profile: { to: '/profile', label: 'Profile', icon: 'profile', section: 'My account' },
  notifications: { to: '/notifications', label: 'Notifications', icon: 'notifications', section: 'My account' },
  wallet: { to: '/wallet', label: 'Wallet', icon: 'wallet', section: 'My account' },
  myAdvisor: { to: '/my-advisor', label: 'My advisor', icon: 'advisor', section: 'Advising' },
  // Teams 3 and 4 (docs/UI_PLAN_TEAMS_3_4.md, "Menu additions")
  terms: { to: '/admin/terms', label: 'Terms', icon: 'terms', section: 'Catalogue' },
  courses: { to: '/admin/courses', label: 'Courses', icon: 'courses', section: 'Catalogue' },
  offerings: { to: '/admin/offerings', label: 'Offerings', icon: 'offerings', section: 'Catalogue' },
  templates: { to: '/templates', label: 'Templates', icon: 'templates', section: 'Scheduling' },
  assign: { to: '/templates/assign', label: 'Assign students', icon: 'assign', section: 'Scheduling' },
  schedule: { to: '/schedule', label: 'My schedule', icon: 'calendar', section: 'Academics' },
  myCourses: { to: '/schedule/courses', label: 'My courses', icon: 'courses', section: 'Academics' },
  swapGroups: { to: '/schedule/swap-groups', label: 'Swap groups', icon: 'swap', section: 'Academics' },
  // Team 5 (docs/UI_PLAN_TEAM_5.md, "Menu additions")
  advising: { to: '/advising', label: 'Advising students', icon: 'advising', section: 'Advising' },
  academicHistory: { to: '/academic-history', label: 'Academic history', icon: 'history', section: 'Academics' },
  transcript: { to: '/transcript', label: 'Transcript', icon: 'transcript', section: 'Academics' },
  preferences: { to: '/preferences', label: 'Preferences', icon: 'preferences', section: 'Advising' },
};

// Every role starts at Home (homeFor takes the first entry)
const MENUS = {
  student: ['home', 'profile', 'schedule', 'myCourses', 'swapGroups'],
  advisingStudent: [
    'home',
    'profile',
    'wallet',
    'myAdvisor',
    'schedule',
    'myCourses',
    'academicHistory',
    'transcript',
    'preferences',
  ],
  advisor: ['home', 'advising', 'profile'],
  coordinator: ['home', 'students', 'advisors', 'templates', 'assign', 'profile'],
  administrator: ['home', 'students', 'accounts', 'terms', 'courses', 'offerings', 'templates', 'profile'],
};

export function menuFor(role, studentType) {
  const key = role === 'student' && studentType === 'advising' ? 'advisingStudent' : role;
  return (MENUS[key] ?? []).map((id) => ({ id, ...ITEMS[id], testId: `nav-${id}` }));
}

// Day-to-day work first, the user's own account last
const SECTION_ORDER = [null, 'Academics', 'Advising', 'People', 'Catalogue', 'Scheduling', 'My account'];

// The menu cut into its sections, for the sidebar headings
export function sectionsOf(items) {
  return SECTION_ORDER.map((title) => ({ title, items: items.filter((item) => item.section === title) })).filter(
    (section) => section.items.length > 0
  );
}

// What a sub-page under a menu entry is, from the end of its path
function subPageOf(rest) {
  if (rest.endsWith('/new')) return 'New';
  if (rest.endsWith('/edit')) return 'Edit';
  if (rest.endsWith('/import')) return 'Import';
  if (rest.endsWith('/adjust')) return 'Adjust';
  if (rest.endsWith('/groups')) return 'Groups';
  return 'Details';
}

// Breadcrumbs for a path: the section, the menu entry it lives under (the longest match), and the
// sub-page if it is deeper. [] for a path under no entry. Pure: pathname in, crumbs out.
export function crumbsFor(pathname) {
  const match = Object.values(ITEMS)
    .filter((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (!match) return [];
  const crumbs = [...(match.section ? [{ label: match.section }] : [{ label: 'Advisely' }]), { label: match.label, to: match.to }];
  if (pathname !== match.to) crumbs.push({ label: subPageOf(pathname.slice(match.to.length)) });
  return crumbs;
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
