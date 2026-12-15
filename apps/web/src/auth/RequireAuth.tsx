import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSession } from './auth-store';

export function RequireAuth() {
  const { token } = useSession();
  const location = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
