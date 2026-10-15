// Guards a group of routes: guests go to /login, other roles go to their own home page
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSession } from './SessionContext.jsx';
import { homeFor } from './menu.js';
import { Spinner } from '../components/ui/Spinner.jsx';
import { ShellSkeleton } from '../components/layout/ShellSkeleton.jsx';
import '../components/ui/DataTable.css';

export function ProtectedRoute({ roles, advisingOnly = false, children }) {
  const { status, user, studentType, isAdvisingStudent } = useSession();
  const location = useLocation();

  if (status === 'loading') return <ShellSkeleton />;
  if (status === 'guest') return <Navigate to="/login" replace state={{ from: location }} />;

  const roleAllowed = !roles || roles.includes(user.role);
  if (!roleAllowed || (advisingOnly && !isAdvisingStudent)) {
    return <Navigate to={homeFor(user.role, studentType)} replace />;
  }

  return children ?? <Outlet />;
}

// For /login and /reset-password: a logged-in user goes straight to their home page
export function GuestRoute({ children }) {
  const { status, user, studentType } = useSession();
  if (status === 'loading') return <Spinner fullPage label="Loading your session" />;
  if (status === 'authed') return <Navigate to={homeFor(user.role, studentType)} replace />;
  return children ?? <Outlet />;
}
