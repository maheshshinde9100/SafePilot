import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useEffect } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { WebSocketProvider } from "./context/WebSocketContext";
import Shell from "./components/Shell";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Telemetry from "./pages/Telemetry";
import Alerts from "./pages/Alerts";
import ControlsPage from "./pages/Controls";
import LocationPage from "./pages/Location";
import AdasPage from "./pages/Adas";
import AdminPage from "./pages/Admin";
import ProtectedRoute from "./components/ProtectedRoute";
import { seedMockData } from "./lib/dataService";
import UsersPage from "./pages/Users";
import Records from "./pages/Records";
import Profile from "./pages/Profile";
import OwnerGarage from "./pages/OwnerGarage";
import OwnerDrivers from "./pages/OwnerDrivers";
import OwnerDriverDetail from "./pages/OwnerDriverDetail";
import VehicleControl from "./pages/VehicleControl";
import RemoteControl from "./pages/RemoteControl";

function Layout() {
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    if (!isAuthenticated) return;
    const enableSeed = import.meta.env.VITE_ENABLE_CLIENT_SEED === "true";
    if (enableSeed) {
      seedMockData().catch(console.warn);
    }
  }, [isAuthenticated]);

  const routes = (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/dashboard" element={<ProtectedRoute allowedRoles={["admin", "owner", "driver", "user"]}><Dashboard /></ProtectedRoute>} />
      <Route path="/telemetry" element={<ProtectedRoute allowedRoles={["admin", "owner", "driver", "user"]}><Telemetry /></ProtectedRoute>} />
      <Route path="/alerts" element={<ProtectedRoute allowedRoles={["admin", "owner", "driver", "user"]}><Alerts /></ProtectedRoute>} />
      <Route path="/adas" element={<ProtectedRoute allowedRoles={["admin", "owner"]}><AdasPage /></ProtectedRoute>} />
      <Route path="/controls" element={<ProtectedRoute allowedRoles={["admin", "owner"]}><ControlsPage /></ProtectedRoute>} />
      <Route path="/location" element={<ProtectedRoute allowedRoles={["admin", "owner"]}><LocationPage /></ProtectedRoute>} />
      <Route path="/admin" element={<ProtectedRoute allowedRoles={["admin"]}><AdminPage /></ProtectedRoute>} />
      <Route path="/users" element={<ProtectedRoute allowedRoles={["admin"]}><UsersPage /></ProtectedRoute>} />
      <Route path="/records" element={<ProtectedRoute allowedRoles={["driver"]}><Records /></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute allowedRoles={["driver", "owner", "admin"]}><Profile /></ProtectedRoute>} />
      <Route path="/garage" element={<ProtectedRoute allowedRoles={["owner", "admin"]}><OwnerGarage /></ProtectedRoute>} />
      <Route path="/owner-drivers" element={<ProtectedRoute allowedRoles={["owner", "admin"]}><OwnerDrivers /></ProtectedRoute>} />
      <Route path="/owner-drivers/:driverId" element={<ProtectedRoute allowedRoles={["owner", "admin"]}><OwnerDriverDetail /></ProtectedRoute>} />
      <Route path="/vehicle-control" element={<ProtectedRoute allowedRoles={["admin", "owner"]}><VehicleControl /></ProtectedRoute>} />
      <Route path="/remote-control" element={<ProtectedRoute allowedRoles={["admin", "owner"]}><RemoteControl /></ProtectedRoute>} />
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );

  return isAuthenticated ? <Shell>{routes}</Shell> : routes;
}

export default function AppLayout() {
  return (
    <AuthProvider>
      <WebSocketProvider>
        <BrowserRouter>
          <Layout />
        </BrowserRouter>
      </WebSocketProvider>
    </AuthProvider>
  );
}