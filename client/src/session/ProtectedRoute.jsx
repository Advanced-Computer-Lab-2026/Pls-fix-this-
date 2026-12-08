// Guards a group of routes: guests go to /login, other roles go to their own home page
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSession } from './SessionContext.jsx';
import { homeFor } from './menu.js';
import { Spinner } from '../components/ui/Spinner.jsx';

// advisingOnly: only advising students may enter. advisingStudentsOnly: other roles may enter too,
// but a student must be an advising student.
export function ProtectedRoute({ roles, advisingOnly = false, advisingStudentsOnly = false, children }) {
  const { status, user, studentType, isAdvisingStudent } = useSession();
  const location = useLocation();

  if (status === 'loading') return <Spinner fullPage label="Loading your session" />;
  if (status === 'guest') return <Navigate to="/login" replace state={{ from: location }} />;

  const roleAllowed = !roles || roles.includes(user.role);
  const normalStudentBlocked = advisingStudentsOnly && user.role === 'student' && !isAdvisingStudent;
  if (!roleAllowed || (advisingOnly && !isAdvisingStudent) || normalStudentBlocked) {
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
