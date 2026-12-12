// The student pages of the website: the assistant's map, and the only pages its answers may link to.
// Built from client/src/session/menu.js and client/src/App.jsx, with the button names on each page.
// tests/chatbot.rules.test.js fails when a student menu page is missing here, so keep them in step.
//
//   id        used by the knowledge base: {{page:payment-requests}}
//   path      the route in App.jsx (":param" = filled in when the page is opened from another one)
//   label     the page's name in the menu, used as the link text
//   where     how a student gets there
//   audience  normal | advising | both
//   linkable  false for pages that need an id the assistant never sees (a bill, a receipt…)
//   about     what the student can see and do there, with the buttons' names

export const SITE_PAGES = [
  {
    id: 'home',
    path: '/',
    label: 'Home',
    where: 'the first item of the menu bar, or the Advisely logo (top left)',
    audience: 'both',
    about:
      "The landing page after signing in: the current term and its teaching week, today's classes (Today's schedule) and the next deadlines (Coming up, with View all).",
  },
  {
    id: 'coming-up',
    path: '/coming-up',
    label: 'Coming up',
    where: 'Home → Coming up → View all',
    audience: 'both',
    about: 'Every date still ahead in the current (or next) term and the term after it, as a timeline.',
  },
  {
    id: 'term-details',
    path: '/terms/:id',
    label: 'Term details',
    where: "Home → the term's name",
    audience: 'both',
    linkable: false,
    about: "All of one term's dates: registration, advising deadline, swap deadline, teaching start and end.",
  },
  {
    id: 'profile',
    path: '/profile',
    label: 'Profile',
    where: 'the account menu (your name, top right) → Profile',
    audience: 'both',
    about:
      'Name, GUC email, student ID, student type, major, current semester, academic standing and schedule status. Advising students also see their advisor (and a temporary advisor while theirs is on sick leave). Nothing here can be edited.',
  },
  {
    id: 'notifications',
    path: '/notifications',
    label: 'Notifications',
    where: 'the bell icon (top right); the number on it counts unread ones',
    audience: 'both',
    about: 'Every in-app notification, newest first. Opening one shows its details and marks it read.',
  },
  {
    id: 'notification-details',
    path: '/notifications/:id',
    label: 'Notification',
    where: 'Notifications → a notification',
    audience: 'both',
    linkable: false,
    about: 'One notification in full.',
  },
  {
    id: 'schedule',
    path: '/schedule',
    label: 'My schedule',
    where: 'the menu bar → My schedule',
    audience: 'both',
    about:
      'The weekly timetable: each class with its course, type (lecture, tutorial, lab), time and room. Buttons: Print, Download PDF, and Sync with Google Calendar (once the schedule is Processed; it also lets the assistant read their Google Calendar and add events they confirm), and Disconnect under it once connected. Advising students: while the schedule is Ready for Student Review, the Slot Change Request button (click the class to change, optionally pick preferred times and write a note, then Send request), and the Change requests tab to follow or Withdraw requests.',
  },
  {
    id: 'my-courses',
    path: '/schedule/courses',
    label: 'My courses',
    where: 'the menu bar → My courses',
    audience: 'both',
    about: 'Every registered course with its credit hours, and the total. Pick a course to see its lecture, tutorial and lab.',
  },
  {
    id: 'course-details',
    path: '/schedule/courses/:courseCode',
    label: 'Course details',
    where: 'My courses → a course',
    audience: 'both',
    about: "One course's lecture, tutorial and lab: days, times, rooms and groups. Link it as /schedule/courses/<course code>.",
  },
  {
    id: 'swap-groups',
    path: '/schedule/swap-groups',
    label: 'Swap groups',
    where: 'the menu bar → Swap groups',
    audience: 'normal',
    about:
      'Whole-schedule group swaps. Tabs: Groups (tick the groups with exactly your courses you would move to, then Request a swap), My requests (Withdraw an open one) and Requests for my group (Take this swap to move into a student\'s group straight away).',
  },
  {
    id: 'academic-history',
    path: '/academic-history',
    label: 'Academic history',
    where: 'the menu bar → Academic history',
    audience: 'advising',
    about:
      'GPA, completed credit hours and current semester, then completed courses with grades, current courses and remaining courses (with credit hours, prerequisites and the season each is offered).',
  },
  {
    id: 'transcript',
    path: '/transcript',
    label: 'Transcript',
    where: 'the menu bar → Transcript',
    audience: 'advising',
    about: 'Pick an attended academic year to see its Winter, Spring and Summer results with makeups and the year GPA; Download PDF saves it.',
  },
  {
    id: 'preferences',
    path: '/preferences',
    label: 'Preferences',
    where: 'the menu bar → Preferences',
    audience: 'advising',
    about:
      'Scheduling preferences for the advisor: preferred and avoided days and times, preferred groups, desired days off, each in priority order, plus a note; Save changes. Open until the advising deadline, read-only after it.',
  },
  {
    id: 'wallet',
    path: '/wallet',
    label: 'Wallet',
    where: 'the menu bar → Finances → Wallet',
    audience: 'advising',
    about: 'The wallet balance and every credit (top-ups, refunds) and debit (payments). Top up adds money by card.',
  },
  {
    id: 'payment-history',
    path: '/payment-history',
    label: 'Payment history',
    where: 'the menu bar → Finances → Payment history',
    audience: 'advising',
    about:
      'Every extra-hours payment and deferred charge with its amount, date and status. View receipt (paid) or View confirmation (added to an installment) opens the document.',
  },
  {
    id: 'payment-requests',
    path: '/payment-requests',
    label: 'Payment requests',
    where: 'the menu bar → Finances → Payment requests',
    audience: 'advising',
    about:
      'Approved extra-hours bills still to settle, by term, each with Pay now (from the wallet, or by card through Continue to card payment) and Add to next installment; also rejected requests with the coordinator\'s note, and a notice when the last card payment did not go through.',
  },
  {
    id: 'financial-record',
    path: '/financial-records/:id',
    label: 'Bill details',
    where: 'Payment requests or Payment history → a bill',
    audience: 'advising',
    linkable: false,
    about: "One extra-hours bill: its courses, hours, price per hour, total and status.",
  },
  {
    id: 'receipt',
    path: '/payments/receipts/:id',
    label: 'Receipt',
    where: 'Payment history → View receipt / View confirmation',
    audience: 'advising',
    linkable: false,
    about: 'A paid receipt or a deferred-payment confirmation, to view or download.',
  },
  {
    id: 'my-requests',
    path: '/my-requests',
    label: 'My requests',
    where: 'the menu bar → My requests',
    audience: 'advising',
    about: 'Extra-hours and exit-exam requests the advisor submitted for you, with their status and the coordinator\'s decision.',
  },
  {
    id: 'graduation-plan',
    path: '/my-graduation-plan',
    label: 'Graduation plan',
    where: 'the menu bar → Graduation plan',
    audience: 'advising',
    about: 'The graduation plan the coordinator accepted: the courses planned in each coming term. Empty until a plan is accepted.',
  },
  {
    id: 'living-plan',
    path: '/my-graduation-plan/living-plan',
    label: 'Live plan',
    where: 'Graduation plan → the Live plan card → See your path',
    audience: 'advising',
    about:
      'When a planned course was failed, dropped or not taken: where each one can go instead, the recommended pick, the new graduation term, "what if a course doesn\'t go well?", and the Continue with this path button that saves the path and tells the advisor.',
  },
  {
    id: 'my-exams',
    path: '/my-exams',
    label: 'My exams',
    where: 'the menu bar → My exams (advising students: Exams → My exams)',
    audience: 'both',
    about:
      "The student's midterms and finals of a term on a calendar (Monthly or Weekly), once that term's exam schedule is published; Download PDF saves them. Advising students also see their arranged clashes here, and Choose now when a clash still needs a choice.",
  },
  {
    id: 'exam-clashes',
    path: '/exam-clashes',
    label: 'Exam clashes',
    where: 'the menu bar → Exams → Exam clashes',
    audience: 'advising',
    about:
      'Exams of the student at the same time (Midterms and Finals tabs) and the ways to sit them: back-to-back in one hall, which the coordinator approves (Ask for back-to-back, with an optional note), or moving an exam to its alternative (an alternate midterm, or a make-up final), arranged at once. Pick a way to try it on the calendar, then confirm it, by the deadline shown: 3 days before the exams. Withdraw the request takes back a back-to-back request.',
  },
  {
    id: 'exam-clash-details',
    path: '/exam-clashes/:id',
    label: 'Exam clash',
    where: 'Exam clashes → Details',
    audience: 'advising',
    linkable: false,
    about: 'One exam clash in full: the exams, the way chosen to sit them and its status.',
  },
  {
    id: 'study-rooms',
    path: '/study-rooms',
    label: 'Book a room',
    where: 'the menu bar → Study rooms → Book a room',
    audience: 'both',
    about:
      'Book an empty study room of buildings C and D for one slot (period) of a day, up to 7 days ahead (no Fridays): pick the day and the slot, filter by building, part and floor, click a free room, add classmates by student ID with Add a classmate (8 students at most), then Book for N students. Everyone in the group gets a confirmation email. At most 2 bookings a day, one room per slot. The assistant can also check free rooms and prepare a booking for the student to confirm.',
  },
  {
    id: 'my-room-bookings',
    path: '/study-rooms/mine',
    label: 'My bookings',
    where: 'the menu bar → Study rooms → My bookings',
    audience: 'both',
    about:
      'The study rooms booked for the student, by them or by a classmate: Upcoming and Past tabs. Cancel booking (the student who booked it) or Leave (a classmate in the group). A class later scheduled in the room cancels the booking, with an email.',
  },
  {
    id: 'messages',
    path: '/messages',
    label: 'Messages',
    where: 'the speech-bubble icon beside the notifications bell (top right)',
    audience: 'advising',
    about:
      'The private chat with the advisor (Message my advisor starts it). The advisor gets an email for each message. A message can be edited or deleted until the advisor has seen it. A chat with a former advisor stays read-only; during a sick-leave cover the chat is with the temporary advisor. The assistant can also draft a message for the student to check and send.',
  },
];

// The pages an answer may link to (see extractLinks in chatbot.rules.js)
export const linkablePages = (pages) => pages.filter((page) => page.linkable !== false);
