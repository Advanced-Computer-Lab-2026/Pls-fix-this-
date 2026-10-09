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
          <Route element={<ProtectedRoute roles={['student']} advisingOnly />}>
            <Route path="/my-advisor" element={<MyAdvisorPage />} />
          </Route>

          <Route element={<ProtectedRoute roles={STAFF} />}>
            <Route path="/students" element={<StudentsPage />} />
            <Route path="/students/:id" element={<StudentDetailsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['coordinator']} />}>
            <Route path="/advisors" element={<AdvisorsPage />} />
          </Route>
          <Route element={<ProtectedRoute roles={['administrator']} />}>
            <Route path="/admin/accounts" element={<AccountsPage />} />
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
