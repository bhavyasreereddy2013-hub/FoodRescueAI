import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/auth';
import { dashboardPath } from '../lib/api';

function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="page-loading" role="status">Loading your account…</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!roles.includes(user.role)) {
    return <Navigate to={dashboardPath(user.role)} replace />;
  }
  return children;
}

export default ProtectedRoute;
