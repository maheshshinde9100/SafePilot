import { Navigate } from "react-router-dom";
import DriveCockpit from "../components/DriveCockpit";
import { useAuth } from "../context/AuthContext";

export default function Dashboard() {
  const { role } = useAuth();

  if (role !== "admin" && role !== "owner") return <Navigate to="/telemetry" replace />;

  return (
    <div className="mx-auto w-full max-w-[1320px] px-3 py-3 sm:px-4 lg:px-6">
      <DriveCockpit />
    </div>
  );
}