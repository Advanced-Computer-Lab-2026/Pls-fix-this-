// Which pages each role sees in the sidebar (UI plan, "Roles and menu").
// Pure: role and studentType in, menu out.

const ITEMS = {
  // Every role's home page (welcome, current term, deadlines, shortcuts); also where they land
  home: { to: '/', label: 'Home', icon: 'home' },
  students: { to: '/students', label: 'Students', icon: 'students' },
  advisors: { to: '/advisors', label: 'Advisors', icon: 'advisors' },
  // Sprint 3: sick leave and cover
  advisorLeaves: { to: '/advisor-leaves', label: 'Advisor leaves', icon: 'clock' },
  sickLeave: { to: '/sick-leave', label: 'My sick leave', icon: 'clock' },
  coverRequests: { to: '/cover-requests', label: 'Cover requests', icon: 'requests' },
  // Groups: the coordinator's advisors with their leaves; the advisor's sick leave with the cover requests
  advisorsGroup: { label: 'Advisors', icon: 'advisors', children: ['advisors', 'advisorLeaves'] },
  sickLeaveGroup: { label: 'Sick leave', icon: 'clock', children: ['sickLeave', 'coverRequests'] },
  accounts: { to: '/admin/accounts', label: 'Accounts', icon: 'accounts' },
  profile: { to: '/profile', label: 'Profile', icon: 'profile' },
  notifications: { to: '/notifications', label: 'Notifications', icon: 'notifications' },
  // Advisor chat: not in the menu bar (an icon beside the bell opens it); here for the page header's icon
  messages: { to: '/messages', label: 'Messages', icon: 'messages' },
  wallet: { to: '/wallet', label: 'Wallet', icon: 'wallet' },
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
  // Sprint 2: the requests staff answer, and the schedule history
  slotChanges: { to: '/slot-change-requests', label: 'Slot changes', icon: 'swap' },
  removals: { to: '/mandatory-removals', label: 'Removals', icon: 'requests' },
  extraHours: { to: '/extra-hours', label: 'Extra hours', icon: 'hours' },
  extraHoursGroup: { label: 'Extra hours', icon: 'hours', children: ['extraHours', 'financialRecords'] },
  activity: { to: '/activity-history', label: 'Activity', icon: 'history' },
  // Team 1: Financial records (reqs 98-101, 127)
  financialRecords: { to: '/financial-records', label: 'Financial records', icon: 'wallet' },
  paymentHistory: { to: '/payment-history', label: 'Payment history', icon: 'history' },
  paymentRequests: { to: '/payment-requests', label: 'Payment requests', icon: 'requests' },
  // A group: hovering (or clicking) it opens its pages. The advising student's money in one place
  finances: { label: 'Finances', icon: 'wallet', children: ['wallet', 'paymentHistory', 'paymentRequests'] },
  // Team 2 Sprint 2
  dashboard: { to: '/dashboard', label: 'Pending work', icon: 'clock' },
  exitExams: { to: '/exit-exams', label: 'Exit exams', icon: 'requests' },
  myRequests: { to: '/my-requests', label: 'My requests', icon: 'requests' },
  // Team 5: graduation plans (reqs 110-114)
  graduationPlans: { to: '/graduation-plans', label: 'Graduation plans', icon: 'graduation' },
  myGraduationPlan: { to: '/my-graduation-plan', label: 'Graduation plan', icon: 'graduation' },
  // Extra feature: accepted plans compared with what happened, most urgent first
  livingPlans: { to: '/living-plans', label: 'Living plans', icon: 'history' },
  // Study rooms: any student books an empty room; the administrator manages rooms and bookings
  bookRoom: { to: '/study-rooms', label: 'Book a room', icon: 'room' },
  myRoomBookings: { to: '/study-rooms/mine', label: 'My bookings', icon: 'terms' },
  studyRooms: { label: 'Study rooms', icon: 'room', children: ['bookRoom', 'myRoomBookings'] },
  roomsAdmin: { to: '/admin/study-rooms', label: 'Study rooms', icon: 'room' },
  // Exams: staff enter and publish the schedules; advising students choose how to sit clashing exams
  examSchedule: { to: '/exam-schedule', label: 'Exam schedule', icon: 'exam' },
  examClashes: { to: '/exam-clashes', label: 'Exam clashes', icon: 'exam' },
  // The coordinator's only exam page: back-to-back requests to approve or turn down
  backToBackRequests: { to: '/exam-clashes', label: 'Exam clashes', icon: 'exam' },
  studentClashes: { to: '/exam-student-clashes', label: 'Student clashes', icon: 'students' },
  myExams: { to: '/my-exams', label: 'My exams', icon: 'exam' },
  examsGroup: { label: 'Exams', icon: 'exam', children: ['myExams', 'examClashes'] },
  adminExams: { label: 'Exams', icon: 'exam', children: ['examSchedule', 'studentClashes'] },
};

// Home comes first for every role: homeFor takes the first entry, so everyone lands on Home
const MENUS = {
  student: ['home', 'profile', 'schedule', 'myCourses', 'swapGroups', 'myExams', 'studyRooms'],
  advisingStudent: [
    'home',
    'profile',
    'schedule',
    'myCourses',
    'academicHistory',
    'transcript',
    'preferences',
    'finances',
    'myRequests',
    'myGraduationPlan',
    'examsGroup',
    'studyRooms',
  ],
  advisor: ['home', 'advising', 'graduationPlans', 'livingPlans', 'slotChanges', 'sickLeaveGroup', 'profile'],
  // Assigning students is the last step of building a template (opened from Schedule templates), not a menu page
  coordinator: ['home', 'dashboard', 'students', 'advisorsGroup', 'templates', 'slotChanges', 'removals', 'extraHoursGroup', 'exitExams', 'graduationPlans', 'backToBackRequests', 'activity', 'profile'],
  administrator: ['home', 'students', 'accounts', 'terms', 'courses', 'offerings', 'templates', 'activity', 'financialRecords', 'adminExams', 'roomsAdmin', 'profile'],
};

const toItem = (id) => {
  const { children, ...item } = ITEMS[id];
  return { id, ...item, testId: `nav-${id}`, ...(children && { children: children.map(toItem) }) };
};

// A group has no page of its own: it has `children`, each a menu item with its own `to`
export function menuFor(role, studentType) {
  const key = role === 'student' && studentType === 'advising' ? 'advisingStudent' : role;
  return (MENUS[key] ?? []).map(toItem);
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

// The menu icon of a top-level page (e.g. '/exit-exams' -> 'requests'), or null; Home has none.
// The page header shows it beside the title, so every list screen carries its menu icon.
export function iconForPath(pathname) {
  if (pathname === '/') return null;
  const item = Object.values(ITEMS).find((entry) => entry.to === pathname);
  return item?.icon ?? null;
}
