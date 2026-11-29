import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({ children, allowedRoles = ["admin"] }) {
  const { isAuthenticated, role, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-3 text-[13px] text-ink-3">
          <span className="h-3.5 w-3.5 animate-spin rounded-full border border-line border-t-accent-soft" />
          Checking session
        </div>
      </div>
    );
  }
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (allowedRoles.length && !allowedRoles.includes(role)) return <Navigate to="/dashboard" replace />;
  return children;
}