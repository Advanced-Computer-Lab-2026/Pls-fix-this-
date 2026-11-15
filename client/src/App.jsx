import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useSession } from './session/SessionContext.jsx';
import { GuestRoute, ProtectedRoute } from './session/ProtectedRoute.jsx';
import { homeFor } from './session/menu.js';
import { AppShell } from './components/layout/AppShell.jsx';
import { Spinner } from './components/ui';
import { NotFound } from './pages/NotFound.jsx';
import { Login } from './pages/auth/Login.jsx';
import { ResetPassword } from './pages/auth/ResetPassword.jsx';
import { StudentsPage } from './pages/students/StudentsPage.jsx';
import { StudentDetailsPage } from './pages/students/StudentDetailsPage.jsx';
import { ProfilePage } from './pages/profile/ProfilePage.jsx';
import { NotificationsPage } from './pages/notifications/NotificationsPage.jsx';
import { NotificationsProvider } from './pages/notifications/NotificationsContext.jsx';
import { WalletPage } from './pages/wallet/WalletPage.jsx';
import { AccountsPage } from './pages/accounts/AccountsPage.jsx';
import { AdvisorsPage } from './pages/advisors/AdvisorsPage.jsx';
import { MyAdvisorPage } from './pages/advisors/MyAdvisorPage.jsx';
import { TermsPage } from './pages/terms/TermsPage.jsx';
import { TermFormPage } from './pages/terms/TermFormPage.jsx';
import { CoursesPage } from './pages/courses/CoursesPage.jsx';
import { CourseDetailsPage } from './pages/courses/CourseDetailsPage.jsx';
import { CourseFormPage } from './pages/courses/CourseFormPage.jsx';
import { CourseImportPage } from './pages/courses/CourseImportPage.jsx';
import { OfferingsPage } from './pages/offerings/OfferingsPage.jsx';
import { OfferingDetailsPage } from './pages/offerings/OfferingDetailsPage.jsx';
import { OfferingFormPage } from './pages/offerings/OfferingFormPage.jsx';
import { OfferingAdjustPage } from './pages/offerings/OfferingAdjustPage.jsx';
import { OfferingGroupsPage } from './pages/offerings/OfferingGroupsPage.jsx';
import { TemplatesPage } from './pages/templates/TemplatesPage.jsx';
import { TemplateBuilderPage } from './pages/templates/TemplateBuilderPage.jsx';
import { AssignStudentsPage } from './pages/templates/AssignStudentsPage.jsx';
import { MySchedulePage } from './pages/schedule/MySchedulePage.jsx';
import { MyCourseDetailsPage, MyCoursesPage } from './pages/schedule/MyCoursesPage.jsx';
import { SwapGroupsPage } from './pages/schedule/SwapGroupsPage.jsx';
import { SlotChangeRequestsPage as MySlotChangeRequestsPage } from './pages/schedule/SlotChangeRequestsPage.jsx';
import { AdvisingStudentsPage } from './pages/advising/AdvisingStudentsPage.jsx';
import { AdvisingDetailsPage } from './pages/advising/AdvisingDetailsPage.jsx';
import { MyAcademicHistoryPage, MyTranscriptPage } from './pages/academic/MyAcademicPages.jsx';
import { MyPreferencesPage } from './pages/preferences/MyPreferencesPage.jsx';
import { FinancialRecordsPage } from './pages/financial/FinancialRecordsPage.jsx';
import { FinancialRecordDetailsPage } from './pages/financial/FinancialRecordDetailsPage.jsx';
import { PaymentHistoryPage } from './pages/financial/PaymentHistoryPage.jsx';
// Team 3, req 43
import { SlotChangeRequestsPage } from './pages/slotChanges/SlotChangeRequestsPage.jsx';
import { SlotChangeRequestDetailsPage } from './pages/slotChanges/SlotChangeRequestDetailsPage.jsx';
import { RemovalRequestsPage } from './pages/mandatory-removals/RemovalRequestsPage.jsx';
import { RemovalRequestDetailsPage } from './pages/mandatory-removals/RemovalRequestDetailsPage.jsx';

// Component gallery for checking the design system; left out of production builds
const DevUi = import.meta.env.DEV ? lazy(() => import('./pages/DevUi.jsx')) : null;

const STAFF = ['coordinator', 'administrator'];

function Home() {
  const { user, studentType } = useSession();
  return <Navigate to={homeFor(user.role, studentType)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/reset-password" element={<ResetPassword />} />
      </Route>

      <Route element={<ProtectedRoute />}>
        <Route
          element={
            <NotificationsProvider>
              <AppShell />
            </NotificationsProvider>
          }
        >
          <Route path="/" element={<Home />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/notifications" element={<NotificationsPage />} />

          {/* Every student may open /wallet: normal students see "wallet not available" there (T19) */}
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="/wallet" element={<WalletPage />} />
          </Route>
          {/* Team 4: the student's own schedule (reqs 31-34, 49) */}
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="/schedule" element={<MySchedulePage />} />
            <Route path="/schedule/courses" element={<MyCoursesPage />} />
            <Route path="/schedule/courses/:courseCode" element={<MyCourseDetailsPage />} />
            <Route path="/schedule/swap-groups" element={<SwapGroupsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['student']} advisingOnly />}>
            <Route path="/my-advisor" element={<MyAdvisorPage />} />
            {/* Team 5: the advising student's own record and preferences (reqs 54-57) */}
            <Route path="/academic-history" element={<MyAcademicHistoryPage />} />
            <Route path="/transcript" element={<MyTranscriptPage />} />
            <Route path="/preferences" element={<MyPreferencesPage />} />
            {/* Team 4: slot-change requests (reqs 40-42) */}
            <Route path="/schedule/change-requests" element={<MySlotChangeRequestsPage />} />
            {/* Team 1: Req 88 - Advising student views Coordinator-approved extra-hours request & bill */}
            <Route path="/extra-hours/:id" element={<FinancialRecordDetailsPage />} />
            {/* Team 1: Req 97 - Advising student views payment & deferred-charge history */}
            <Route path="/payment-history" element={<PaymentHistoryPage />} />
          </Route>

          {/* Team 1: Financial record / extra-hours details (Req 101 for STAFF, Req 88 for Advising Students) */}
          <Route element={<ProtectedRoute roles={['coordinator', 'administrator', 'student']} />}>
            <Route path="/financial-records/:id" element={<FinancialRecordDetailsPage />} />
          </Route>

          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/students/:id" element={<StudentDetailsPage />} />
            {/* Team 1: Financial records (reqs 98-100, 127) */}
            <Route path="/financial-records" element={<FinancialRecordsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            <Route path="/advisors" element={<AdvisorsPage />} />
          </Route>
          {/* Team 3: advising students' slot-change requests (req 43). Advisors see their own students', coordinators all */}
          <Route element={<ProtectedRoute roles={['advisor', 'coordinator']} />}>
            <Route path="/slot-change-requests" element={<SlotChangeRequestsPage />} />
            {/* Req 46: one request, opened from the list */}
            <Route path="/slot-change-requests/:id" element={<SlotChangeRequestDetailsPage />} />
          </Route>
          {/* Team 5: advising students list and details (reqs 50-53) */}
          <Route element={<ProtectedRoute roles={['advisor']} />}>
            <Route path="/advising" element={<AdvisingStudentsPage />} />
            <Route path="/advising/:studentId" element={<AdvisingDetailsPage />} />
          </Route>
          {/* Team 5: mandatory-course removal requests (reqs 65-68) */}
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            <Route path="/mandatory-removals" element={<RemovalRequestsPage />} />
            <Route path="/mandatory-removals/:id" element={<RemovalRequestDetailsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/admin/accounts" element={<AccountsPage />} />
            {/* Team 3: terms (reqs 16-17) */}
            <Route path="/admin/terms" element={<TermsPage />} />
            <Route path="/admin/terms/new" element={<TermFormPage />} />
            <Route path="/admin/terms/:id" element={<TermFormPage />} />
            {/* Team 3: course catalogue (reqs 18-21) */}
            <Route path="/admin/courses" element={<CoursesPage />} />
            <Route path="/admin/courses/new" element={<CourseFormPage />} />
            <Route path="/admin/courses/import" element={<CourseImportPage />} />
            <Route path="/admin/courses/:id" element={<CourseDetailsPage />} />
            <Route path="/admin/courses/:id/edit" element={<CourseFormPage />} />
            {/* Team 3: course offerings (reqs 22, 23) */}
            <Route path="/admin/offerings" element={<OfferingsPage />} />
            <Route path="/admin/offerings/new" element={<OfferingFormPage />} />
            <Route path="/admin/offerings/:id" element={<OfferingDetailsPage />} />
            <Route path="/admin/offerings/:id/adjust" element={<OfferingAdjustPage />} />
            <Route path="/admin/offerings/:id/groups" element={<OfferingGroupsPage />} />
          </Route>

          {/* Team 4: schedule templates (reqs 28, 29). Administrators read, coordinators build */}
          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/templates" element={<TemplatesPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            {/* Team 4: assign normal students to a published group (req 30) */}
            <Route path="/templates/assign" element={<AssignStudentsPage />} />
            <Route path="/templates/lecture-groups/new" element={<TemplateBuilderPage kind="lecture" />} />
            <Route path="/templates/lecture-groups/:lectureGroupId" element={<TemplateBuilderPage kind="lecture" />} />
            <Route path="/templates/lecture-groups/:lectureGroupId/tutorial-groups/new" element={<TemplateBuilderPage kind="tutorial" />} />
            <Route path="/templates/tutorial-groups/:tutorialGroupId" element={<TemplateBuilderPage kind="tutorial" />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>

      {DevUi && (
        <Route
          path="/dev/ui"
          element={
            <Suspense fallback={<Spinner fullPage />}>
              <DevUi />
            </Suspense>
          }
        />
      )}
    </Routes>
  );
}
