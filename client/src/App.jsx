import { lazy, Suspense } from 'react';
import { Outlet, Route, Routes } from 'react-router-dom';
import { GuestRoute, ProtectedRoute } from './session/ProtectedRoute.jsx';
import { NotificationsProvider } from './session/NotificationsContext.jsx';
import { AppShell } from './components/layout/AppShell.jsx';
import { FocusLayout } from './components/layout/FocusLayout.jsx';
import { Spinner } from './components/ui';
import { Login } from './pages/auth/Login.jsx';
import { ResetPassword } from './pages/auth/ResetPassword.jsx';
import { NotFound } from './pages/Placeholder.jsx';
import { HomePage } from './pages/home/HomePage.jsx';
// Everyone
import { ProfilePage } from './pages/account/ProfilePage.jsx';
// Lina's notifications and wallet screens (Lina-ui-trial)
import { NotificationsPage } from './pages/notifications/NotificationsPage.jsx';
import { MessagesProvider } from './session/MessagesContext.jsx';
import { MessagesPage } from './pages/messages/MessagesPage.jsx';
import { NotificationDetailsPage } from './pages/notifications/NotificationDetailsPage.jsx';
import { TermDetailsPage } from './pages/terms/TermDetailsPage.jsx';
import { ComingUpPage } from './pages/terms/ComingUpPage.jsx';
// Students
import { WalletPage } from './pages/wallet/WalletPage.jsx';
import { MySchedulePage } from './pages/schedule/MySchedulePage.jsx';
import { MyCoursesPage } from './pages/schedule/MyCoursesPage.jsx';
import { MyCourseDetailsPage } from './pages/schedule/MyCourseDetailsPage.jsx';
import { SwapGroupsPage } from './pages/schedule/SwapGroupsPage.jsx';
import { MyAcademicHistoryPage, MyTranscriptPage } from './pages/academic/MyAcademicPages.jsx';
import { MyPreferencesPage } from './pages/academic/MyPreferencesPage.jsx';
// Staff
import { StudentsPage } from './pages/students/StudentsPage.jsx';
import { StudentDetailsPage } from './pages/students/StudentDetailsPage.jsx';
import { AdvisorsPage } from './pages/staff/AdvisorsPage.jsx';
// Sprint 3: sick leave and the temporary cover of the advisor's students
import { SickLeavePage } from './pages/leaves/SickLeavePage.jsx';
import { CoverRequestsPage } from './pages/leaves/CoverRequestsPage.jsx';
import { AdvisorLeavesPage, AdvisorLeavePage } from './pages/leaves/AdvisorLeavesPage.jsx';
import { AccountsPage } from './pages/staff/AccountsPage.jsx';
import { AdvisingStudentsPage } from './pages/advising/AdvisingStudentsPage.jsx';
import { AdvisingDetailsPage } from './pages/advising/AdvisingDetailsPage.jsx';
import { RequestExtraHoursPage } from './pages/advising/RequestExtraHoursPage.jsx';
import { RequestExitExamPage } from './pages/advising/RequestExitExamPage.jsx';
import { SlotChangeRequestsPage } from './pages/requests/SlotChangeRequestsPage.jsx';
import { SlotChangeRequestPage } from './pages/requests/SlotChangeRequestPage.jsx';
import { RemovalRequestPage, RemovalRequestsPage } from './pages/requests/RemovalRequestsPage.jsx';
import { ExtraHoursRequestPage, ExtraHoursRequestsPage } from './pages/requests/ExtraHoursRequestsPage.jsx';
import { ActivityHistoryPage } from './pages/requests/ActivityHistoryPage.jsx';
// Team 2 Sprint 2: exit exams (108, 109, 115), a student's own requests (95, 115), pending-work dashboard (122)
import { ExitExamRequestPage, ExitExamRequestsPage } from './pages/requests/ExitExamRequestsPage.jsx';
import { MyRequestsPage } from './pages/requests/MyRequestsPage.jsx';
import { DashboardPage } from './pages/dashboard/DashboardPage.jsx';
// Team 3: terms, catalogue, offerings
import { TermsPage } from './pages/terms/TermsPage.jsx';
import { TermFormPage } from './pages/terms/TermFormPage.jsx';
import { CoursesPage } from './pages/courses/CoursesPage.jsx';
import { CourseDetailsPage } from './pages/courses/CourseDetailsPage.jsx';
import { CourseFormPage } from './pages/courses/CourseFormPage.jsx';
import { CourseImportPage } from './pages/courses/CourseImportPage.jsx';
import { OfferingsPage } from './pages/offerings/OfferingsPage.jsx';
import { OfferingFormPage } from './pages/offerings/OfferingFormPage.jsx';
import { AddGroupPage } from './pages/offerings/AddGroupPage.jsx';
import { OfferingDetailsPage } from './pages/offerings/OfferingDetailsPage.jsx';
import { OfferingEditPage } from './pages/offerings/OfferingEditPage.jsx';
import { OfferingAdjustPage } from './pages/offerings/OfferingAdjustPage.jsx';
import { OfferingGroupsPage } from './pages/offerings/OfferingGroupsPage.jsx';
// Team 4: templates
import { TemplatesPage } from './pages/templates/TemplatesPage.jsx';
import { TemplateBuilderPage } from './pages/templates/TemplateBuilderPage.jsx';
import { AssignStudentsPage } from './pages/templates/AssignStudentsPage.jsx';
import { TemplateWizardPage } from './pages/templates/TemplateWizardPage.jsx';
// Team 1: financial records and payment history
import { FinancialRecordsPage } from './pages/financial/FinancialRecordsPage.jsx';
import { FinancialRecordDetailsPage } from './pages/financial/FinancialRecordDetailsPage.jsx';
import { PaymentHistoryPage } from './pages/financial/PaymentHistoryPage.jsx';
// Team 5: graduation plans (reqs 103-114)
import { GraduationPlansPage } from './pages/graduation-plans/GraduationPlansPage.jsx';
import { GraduationPlanDetailsPage } from './pages/graduation-plans/GraduationPlanDetailsPage.jsx';
import { MyGraduationPlanPage } from './pages/graduation-plans/MyGraduationPlanPage.jsx';
// Extra feature: the Living plans of an Advisor's students
import { LivingPlansPage } from './pages/graduation-plans/LivingPlansPage.jsx';
import { LivingPlanPage } from './pages/graduation-plans/LivingPlanPage.jsx';
import { PaymentRequestsPage } from './pages/payments/PaymentRequestsPage.jsx';
import { ReceiptPage } from './pages/payments/ReceiptPage.jsx';
// Study rooms: students book an empty room of buildings C and D; administrators manage the rooms
import { BookRoomPage } from './pages/rooms/BookRoomPage.jsx';
import { MyRoomBookingsPage } from './pages/rooms/MyRoomBookingsPage.jsx';
import { RoomsAdminPage } from './pages/rooms/RoomsAdminPage.jsx';
// Exams: staff enter and publish the exam schedules; advising students' clashes are solved by choice
import { ExamSchedulePage } from './pages/exams/ExamSchedulePage.jsx';
import { ExamClashesPage } from './pages/exams/ExamClashesPage.jsx';
import { ExamClashDetailsPage } from './pages/exams/ExamClashDetailsPage.jsx';
import { ExamTimetablePage } from './pages/exams/ExamTimetablePage.jsx';
import { StudentClashesPage } from './pages/exams/StudentClashesPage.jsx';

// The design system on one page; left out of production builds
const DevUi = import.meta.env.DEV ? lazy(() => import('./pages/DevUi.jsx')) : null;

const STAFF = ['coordinator', 'administrator'];
const ADVISING_STAFF = ['advisor', 'coordinator'];

// Routes that show the same page in two modes (new / edit) get a key, so moving between them starts
// the form afresh instead of keeping the other mode's state
export default function App() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
      </Route>

      <Route
        element={
          <ProtectedRoute>
            <NotificationsProvider>
              <MessagesProvider>
                <Outlet />
              </MessagesProvider>
            </NotificationsProvider>
          </ProtectedRoute>
        }
      >
        {/* Notifications: a screen of its own, without the menu bar (FocusLayout) */}
        <Route element={<FocusLayout />}>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/notifications/:id" element={<NotificationDetailsPage />} />
        </Route>
        {/* Req 83: an Advisor requests extra hours for their advising student, full screen. No Close
            button: the page has its own Back to the student */}
        <Route element={<FocusLayout closable={false} />}>
          <Route element={<ProtectedRoute roles={['advisor']} />}>
            <Route path="/advising/:studentId/extra-hours/new" element={<RequestExtraHoursPage />} />
            {/* Req 108: an exit exam for the student's one remaining failed course */}
            <Route path="/advising/:studentId/exit-exam/new" element={<RequestExitExamPage />} />
          </Route>
        </Route>

        <Route element={<AppShell />}>
          {/* Everyone */}
          <Route path="/" element={<HomePage />} />
          <Route path="/terms/:id" element={<TermDetailsPage />} />
          <Route path="/coming-up" element={<ComingUpPage />} />
          <Route path="/profile" element={<ProfilePage />} />

          {/* Advisor chat: advisors and advising students (the page sends normal students home) */}
          <Route element={<ProtectedRoute roles={['advisor', 'student']} />}>
            <Route path="/messages" element={<MessagesPage />} />
          </Route>

          {/* Students (reqs 13, 31-42, 49). Normal students see why there's no wallet. */}
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/schedule" element={<MySchedulePage />} />
            <Route path="/schedule/courses" element={<MyCoursesPage />} />
            <Route path="/schedule/courses/:courseCode" element={<MyCourseDetailsPage />} />
            <Route path="/schedule/swap-groups" element={<SwapGroupsPage />} />
            <Route path="/study-rooms" element={<BookRoomPage />} />
            <Route path="/study-rooms/mine" element={<MyRoomBookingsPage />} />
            <Route path="/my-exams" element={<ExamTimetablePage key="mine" />} />
          </Route>
          {/* Exam clashes: an advising student's own; the coordinator's back-to-back requests.
              Normal students and advisors have no part, and the administrator only builds the schedule. */}
          <Route element={<ProtectedRoute roles={['student', 'coordinator']} advisingStudentsOnly />}>
            <Route path="/exam-clashes" element={<ExamClashesPage />} />
            <Route path="/exam-clashes/:id" element={<ExamClashDetailsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/exam-timetable/:studentId" element={<ExamTimetablePage key="student" />} />
          </Route>
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/admin/study-rooms" element={<RoomsAdminPage />} />
          </Route>
          {/* Advising students (reqs 15, 54-57) */}
          <Route element={<ProtectedRoute roles={['student']} advisingOnly />}>
            <Route path="/academic-history" element={<MyAcademicHistoryPage />} />
            <Route path="/transcript" element={<MyTranscriptPage />} />
            <Route path="/preferences" element={<MyPreferencesPage />} />
            <Route path="/my-requests" element={<MyRequestsPage />} />
            {/* Team 1: Req 97 - Advising student views payment & deferred-charge history */}
            <Route path="/payment-history" element={<PaymentHistoryPage />} />
            {/* Team 5: the student's accepted graduation plan (req 114) */}
            <Route path="/my-graduation-plan" element={<MyGraduationPlanPage />} />
            <Route path="/my-graduation-plan/living-plan" element={<LivingPlanPage />} />
            {/* Team 1: Req 88 - approved extra-hours requests to pay now or defer (reqs 90-92) */}
            <Route path="/payment-requests" element={<PaymentRequestsPage />} />
          </Route>

          {/* Team 1: Financial record / extra-hours details (Req 101 for STAFF, Req 88 for Advising Students) */}
          <Route element={<ProtectedRoute roles={['coordinator', 'administrator', 'student']} />}>
            <Route path="/financial-records/:id" element={<FinancialRecordDetailsPage />} />
            {/* Team 1: Req 94 - a settled bill's payment receipt or deferred-payment confirmation */}
            <Route path="/payments/receipts/:id" element={<ReceiptPage />} />
          </Route>

          {/* Coordinators and administrators */}
          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/students/:id" element={<StudentDetailsPage />} />
            <Route path="/templates" element={<TemplatesPage />} />
            <Route path="/activity-history" element={<ActivityHistoryPage />} />
            {/* Team 1: Financial records (reqs 98-100, 127) */}
            <Route path="/financial-records" element={<FinancialRecordsPage />} />
          </Route>
          {/* The exam schedule: the administrator only (the coordinator just decides back-to-back requests) */}
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/exam-schedule" element={<ExamSchedulePage />} />
            <Route path="/exam-student-clashes" element={<StudentClashesPage />} />
          </Route>

          {/* Coordinators */}
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            <Route path="/advisors" element={<AdvisorsPage />} />
            <Route path="/advisor-leaves" element={<AdvisorLeavesPage />} />
            <Route path="/advisor-leaves/:id" element={<AdvisorLeavePage />} />
            <Route path="/mandatory-removals" element={<RemovalRequestsPage />} />
            <Route path="/mandatory-removals/:id" element={<RemovalRequestPage />} />
            <Route path="/extra-hours" element={<ExtraHoursRequestsPage />} />
            <Route path="/extra-hours/:id" element={<ExtraHoursRequestPage />} />
            <Route path="/exit-exams" element={<ExitExamRequestsPage />} />
            <Route path="/exit-exams/:id" element={<ExitExamRequestPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/templates/assign" element={<AssignStudentsPage />} />
            {/* The step-by-step flow: lecture group -> lectures -> tutorial group -> tutorials & labs */}
            <Route path="/templates/new" element={<TemplateWizardPage />} />
            <Route path="/templates/lecture-groups/new" element={<TemplateBuilderPage key="lg-new" kind="lecture" />} />
            <Route path="/templates/lecture-groups/:lectureGroupId" element={<TemplateBuilderPage key="lg-edit" kind="lecture" />} />
            <Route path="/templates/lecture-groups/:lectureGroupId/tutorial-groups/new" element={<TemplateBuilderPage key="tg-new" kind="tutorial" />} />
            <Route path="/templates/tutorial-groups/:tutorialGroupId" element={<TemplateBuilderPage key="tg-edit" kind="tutorial" />} />
          </Route>

          {/* Advisors */}
          <Route element={<ProtectedRoute roles={['advisor']} />}>
            <Route path="/advising" element={<AdvisingStudentsPage />} />
            <Route path="/advising/:studentId" element={<AdvisingDetailsPage />} />
            <Route path="/sick-leave" element={<SickLeavePage />} />
            <Route path="/cover-requests" element={<CoverRequestsPage />} />
          </Route>

          {/* Advisors and coordinators: slot-change requests (reqs 43-46) */}
          <Route element={<ProtectedRoute roles={ADVISING_STAFF} />}>
            <Route path="/slot-change-requests" element={<SlotChangeRequestsPage />} />
            <Route path="/slot-change-requests/:id" element={<SlotChangeRequestPage />} />
          </Route>
          {/* Team 5: submitted graduation plans (req 110) */}
          <Route element={<ProtectedRoute roles={['advisor', 'coordinator']} />}>
            <Route path="/graduation-plans" element={<GraduationPlansPage />} />
            <Route path="/graduation-plans/:id" element={<GraduationPlanDetailsPage />} />
            <Route path="/living-plans" element={<LivingPlansPage />} />
            <Route path="/living-plans/:studentId" element={<LivingPlanPage />} />
          </Route>

          {/* Administrators: accounts, and Team 3's terms, catalogue and offerings */}
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/admin/accounts" element={<AccountsPage />} />
            <Route path="/admin/terms" element={<TermsPage />} />
            <Route path="/admin/terms/new" element={<TermFormPage key="new" />} />
            <Route path="/admin/terms/:id" element={<TermFormPage key="edit" />} />
            <Route path="/admin/courses" element={<CoursesPage />} />
            <Route path="/admin/courses/new" element={<CourseFormPage key="new" />} />
            <Route path="/admin/courses/import" element={<CourseImportPage />} />
            <Route path="/admin/courses/:id" element={<CourseDetailsPage />} />
            <Route path="/admin/courses/:id/edit" element={<CourseFormPage key="edit" />} />
            <Route path="/admin/offerings" element={<OfferingsPage />} />
            <Route path="/admin/offerings/new" element={<OfferingFormPage />} />
            <Route path="/admin/offerings/add-group" element={<AddGroupPage />} />
            <Route path="/admin/offerings/:id" element={<OfferingDetailsPage />} />
            <Route path="/admin/offerings/:id/edit" element={<OfferingEditPage />} />
            <Route path="/admin/offerings/:id/adjust" element={<OfferingAdjustPage />} />
            <Route path="/admin/offerings/:id/groups" element={<OfferingGroupsPage />} />
          </Route>

          {DevUi && (
            <Route
              path="/dev/ui"
              element={
                <Suspense fallback={<Spinner />}>
                  <DevUi />
                </Suspense>
              }
            />
          )}

          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
