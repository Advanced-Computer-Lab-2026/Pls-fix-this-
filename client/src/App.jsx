import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { GuestRoute, ProtectedRoute } from './session/ProtectedRoute.jsx';
import { NotificationsProvider } from './session/NotificationsContext.jsx';
import { AppShell } from './components/layout/AppShell.jsx';
import { Spinner } from './components/ui';
import { Login } from './pages/auth/Login.jsx';
import { HomePage } from './pages/home/HomePage.jsx';
import { TermDetailsPage } from './pages/terms/TermDetailsPage.jsx';
import { ComingUpPage } from './pages/terms/ComingUpPage.jsx';
import { NotFound, Placeholder, ResetPassword } from './pages/Placeholder.jsx';

// The design system on one page; left out of production builds
const DevUi = import.meta.env.DEV ? lazy(() => import('./pages/DevUi.jsx')) : null;

const STAFF = ['coordinator', 'administrator'];

// Screens are being rebuilt in the new design. Until one is, its route (and the role checks around
// it) already works and shows a placeholder with the screen's title. docs/UI_PLAN_*.md describe them.
const screen = (title) => <Placeholder title={title} />;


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
          {/* Every role's home page and landing page */}
          <Route path="/" element={<HomePage />} />
          {/* Any role: one term and all its dates (administrators also get "Edit term" there) */}
          <Route path="/terms/:id" element={<TermDetailsPage />} />
          {/* Any role: every upcoming date (the home page's "Coming up" → View all) */}
          <Route path="/coming-up" element={<ComingUpPage />} />
          <Route path="/profile" element={screen('Profile')} />
          <Route path="/notifications" element={screen('Notifications')} />

          {/* Every student may open /wallet: normal students see "wallet not available" there */}
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="/wallet" element={screen('Wallet')} />
          </Route>
          {/* Team 4: the student's own schedule (reqs 31-34, 49) */}
          <Route element={<ProtectedRoute roles={['student']} />}>
            <Route path="/schedule" element={screen('My schedule')} />
            <Route path="/schedule/courses" element={screen('My courses')} />
            <Route path="/schedule/courses/:courseCode" element={screen('Course')} />
            <Route path="/schedule/swap-groups" element={screen('Swap groups')} />
          </Route>
          <Route element={<ProtectedRoute roles={['student']} advisingOnly />}>
            <Route path="/my-advisor" element={screen('My advisor')} />
            {/* Team 5: the advising student's own record and preferences (reqs 54-57) */}
            <Route path="/academic-history" element={screen('Academic history')} />
            <Route path="/transcript" element={screen('Transcript')} />
            <Route path="/preferences" element={screen('Preferences')} />
          </Route>

          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/students" element={screen('Students')} />
            <Route path="/students/:id" element={screen('Student')} />
          </Route>
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            <Route path="/advisors" element={screen('Advisors')} />
          </Route>
          {/* Team 5: advising students list and details (reqs 50-53) */}
          <Route element={<ProtectedRoute roles={['advisor']} />}>
            <Route path="/advising" element={screen('Advising students')} />
            <Route path="/advising/:studentId" element={screen('Advising student')} />
          </Route>
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/admin/accounts" element={screen('Accounts')} />
            {/* Team 3: terms (reqs 16-17) */}
            <Route path="/admin/terms" element={screen('Terms')} />
            <Route path="/admin/terms/new" element={screen('New term')} />
            <Route path="/admin/terms/:id" element={screen('Edit term')} />
            {/* Team 3: course catalogue (reqs 18-21, 128) */}
            <Route path="/admin/courses" element={screen('Courses')} />
            <Route path="/admin/courses/new" element={screen('New course')} />
            <Route path="/admin/courses/import" element={screen('Import courses')} />
            <Route path="/admin/courses/:id" element={screen('Course')} />
            <Route path="/admin/courses/:id/edit" element={screen('Edit course')} />
            {/* Team 3: course offerings (reqs 22-27) */}
            <Route path="/admin/offerings" element={screen('Offerings')} />
            <Route path="/admin/offerings/new" element={screen('New offering')} />
            <Route path="/admin/offerings/:id" element={screen('Offering')} />
            <Route path="/admin/offerings/:id/adjust" element={screen('Adjust offering')} />
            <Route path="/admin/offerings/:id/groups" element={screen('Offering groups')} />
          </Route>

          {/* Team 4: schedule templates (reqs 28, 29). Administrators read, coordinators build */}
          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/templates" element={screen('Templates')} />
          </Route>
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            {/* Team 4: assign normal students to a published group (req 30) */}
            <Route path="/templates/assign" element={screen('Assign students')} />
            <Route path="/templates/lecture-groups/new" element={screen('New lecture group')} />
            <Route path="/templates/lecture-groups/:lectureGroupId" element={screen('Lecture group')} />
            <Route path="/templates/lecture-groups/:lectureGroupId/tutorial-groups/new" element={screen('New tutorial group')} />
            <Route path="/templates/tutorial-groups/:tutorialGroupId" element={screen('Tutorial group')} />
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
