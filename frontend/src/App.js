// LifeCare application root (owner: SUP-FE). Imports ONLY from ./lifecare.
import React from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { enGB } from "date-fns/locale";

import theme from "./lifecare/theme";
import { AuthProvider, useAuth, homePathFor, ROLE_GROUPS } from "./lifecare/auth/AuthContext";
import RequireAuth, { FullPageLoader } from "./lifecare/auth/RequireAuth";
import AppShell from "./lifecare/layout/AppShell";

import LoginPage from "./lifecare/pages/auth/LoginPage";
import ForgotPasswordPage from "./lifecare/pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "./lifecare/pages/auth/ResetPasswordPage";
import ProfilePage from "./lifecare/pages/profile/ProfilePage";
import UsersPage from "./lifecare/pages/admin/UsersPage";
import MasterDataPage from "./lifecare/pages/admin/MasterDataPage";
import PoliciesPage from "./lifecare/pages/admin/PoliciesPage";
import AuditPage from "./lifecare/pages/admin/AuditPage";
import NotificationSettingsPage from "./lifecare/pages/admin/NotificationSettingsPage";
import NotificationsPage from "./lifecare/pages/notifications/NotificationsPage";
import ReceptionDashboard from "./lifecare/pages/reception/ReceptionDashboard";
import SchedulePage from "./lifecare/pages/reception/SchedulePage";
import BookAppointmentPage from "./lifecare/pages/reception/BookAppointmentPage";
import RemindersPage from "./lifecare/pages/manager/RemindersPage";
import MySessionsPage from "./lifecare/pages/provider/MySessionsPage";
import MyAvailabilityPage from "./lifecare/pages/provider/MyAvailabilityPage";
import AppointmentDetailPage from "./lifecare/pages/appointments/AppointmentDetailPage";
import PatientsPage from "./lifecare/pages/patients/PatientsPage";
import PatientDetailPage from "./lifecare/pages/patients/PatientDetailPage";
import OperationsDashboard from "./lifecare/pages/manager/OperationsDashboard";
import RostersPage from "./lifecare/pages/manager/RostersPage";
import ClinicSetupPage from "./lifecare/pages/manager/ClinicSetupPage";
import AnalyticsPage from "./lifecare/pages/manager/AnalyticsPage";
import ComparePage from "./lifecare/pages/manager/ComparePage";
import ScenariosPage from "./lifecare/pages/manager/ScenariosPage";
import { CustomerProvider } from "./lifecare/customer/CustomerContext";
import PortalSignInPage from "./lifecare/customer/PortalSignInPage";
import PortalVerifyPage from "./lifecare/customer/PortalVerifyPage";
import PortalSetupPage from "./lifecare/customer/PortalSetupPage";
import PortalHomePage from "./lifecare/customer/PortalHomePage";
import PortalBookPage from "./lifecare/customer/PortalBookPage";
import PortalAppointmentsPage from "./lifecare/customer/PortalAppointmentsPage";
import HomePage from "./lifecare/pages/home/HomePage";

const { admin, audit, management, frontDesk, provider } = ROLE_GROUPS;

// Route table (CONTRACT.md "Frontend contract").
export const APP_ROUTES = [
  { path: "/profile", element: <ProfilePage />, roles: null },
  { path: "/notifications", element: <NotificationsPage />, roles: null },
  { path: "/admin/users", element: <UsersPage />, roles: admin },
  { path: "/admin/master-data", element: <MasterDataPage />, roles: admin },
  { path: "/admin/policies", element: <PoliciesPage />, roles: admin },
  { path: "/admin/audit", element: <AuditPage />, roles: audit },
  { path: "/admin/notifications", element: <NotificationSettingsPage />, roles: admin },
  { path: "/reception", element: <ReceptionDashboard />, roles: frontDesk },
  { path: "/reception/schedule", element: <SchedulePage />, roles: frontDesk },
  { path: "/reception/book", element: <BookAppointmentPage />, roles: frontDesk },
  { path: "/manager/reminders", element: <RemindersPage />, roles: frontDesk },
  { path: "/provider", element: <MySessionsPage />, roles: provider },
  { path: "/provider/availability", element: <MyAvailabilityPage />, roles: provider },
  { path: "/appointments/:id", element: <AppointmentDetailPage />, roles: frontDesk },
  { path: "/patients", element: <PatientsPage />, roles: frontDesk },
  { path: "/patients/:id", element: <PatientDetailPage />, roles: frontDesk },
  { path: "/manager", element: <OperationsDashboard />, roles: management },
  { path: "/manager/rosters", element: <RostersPage />, roles: management },
  { path: "/manager/clinic-setup", element: <ClinicSetupPage />, roles: management },
  { path: "/manager/analytics", element: <AnalyticsPage />, roles: management },
  { path: "/manager/compare", element: <ComparePage />, roles: management },
  { path: "/manager/scenarios", element: <ScenariosPage />, roles: management },
];

function RoleHome() {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  return <Navigate to={user ? homePathFor(user.role) : "/login"} replace />;
}

// "/" : public home page for visitors; signed-in staff go straight to their own dashboard.
function HomeGate() {
  const { user, loading } = useAuth();
  if (loading) return <FullPageLoader />;
  return user ? <Navigate to={homePathFor(user.role)} replace /> : <HomePage />;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeGate />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />

      {/* Patient portal: separate session; shown only when the API reports the portal as enabled. */}
      <Route path="/portal" element={<CustomerProvider><Outlet /></CustomerProvider>}>
        <Route index element={<PortalSignInPage />} />
        <Route path="verify" element={<PortalVerifyPage />} />
        <Route path="setup" element={<PortalSetupPage />} />
        <Route path="home" element={<PortalHomePage />} />
        <Route path="book" element={<PortalBookPage />} />
        <Route path="appointments" element={<PortalAppointmentsPage />} />
        <Route path="*" element={<Navigate to="/portal" replace />} />
      </Route>

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        {APP_ROUTES.map((r) => (
          <Route
            key={r.path}
            path={r.path}
            element={r.roles ? <RequireAuth roles={r.roles}>{r.element}</RequireAuth> : r.element}
          />
        ))}
        <Route path="*" element={<RoleHome />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={enGB}>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </LocalizationProvider>
    </ThemeProvider>
  );
}
