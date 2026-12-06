import React, { lazy, Suspense, useCallback } from "react";
import {
  BrowserRouter as Router,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationProvider } from "./components/NotificationSystem";
import { AuthProvider, useAuth } from "./components/AuthProvider";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { RoleGuard } from "./app/RoleGuard";
import { Spinner } from "./design/ui";
import { useTranslation } from "react-i18next";
import { useOfflineAlertSync } from "./features/alert/useOfflineAlertSync";
import { useUiStore } from "./app/uiStore";
import { WorkspaceLayout } from "./components/WorkspaceLayout";
import { PwaInstallPrompt } from "./components/PwaInstallPrompt";
import "./App.css";

const HomeAlertPage = lazy(() =>
  import("./pages/HomeAlertPage").then((module) => ({
    default: module.HomeAlertPage,
  })),
);
const IncidentTrackingPage = lazy(() =>
  import("./pages/IncidentTrackingPage").then((module) => ({
    default: module.IncidentTrackingPage,
  })),
);
const FirstAidPage = lazy(() =>
  import("./pages/FirstAid").then((module) => ({
    default: module.FirstAidPage,
  })),
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((module) => ({
    default: module.LoginPage,
  })),
);
const SignupPage = lazy(() =>
  import("./pages/LoginPage").then((module) => ({
    default: module.SignupPage,
  })),
);
const UnauthorizedPage = lazy(() =>
  import("./pages/LoginPage").then((module) => ({
    default: module.UnauthorizedPage,
  })),
);

const DispatcherDashboardPage = lazy(() =>
  import("./pages/DispatcherDashboardPage").then((module) => ({
    default: module.DispatcherDashboardPage,
  })),
);
const DispatcherPage = lazy(() =>
  import("./pages/DispatcherPage").then((module) => ({
    default: module.DispatcherPage,
  })),
);
const VolunteerManagementPage = lazy(() =>
  import("./pages/VolunteerManagementPage").then((module) => ({
    default: module.VolunteerManagementPage,
  })),
);
const HospitalManagementPage = lazy(() =>
  import("./pages/HospitalManagementPage").then((module) => ({
    default: module.HospitalManagementPage,
  })),
);
const VolunteerMode = lazy(() =>
  import("./pages/VolunteerMode").then((module) => ({
    default: module.VolunteerMode,
  })),
);
const AnalyticsPage = lazy(() =>
  import("./pages/AnalyticsPage").then((module) => ({
    default: module.AnalyticsPage,
  })),
);
const SuperAdminConsole = lazy(() =>
  import("./pages/SuperAdminConsole").then((module) => ({ default: module.SuperAdminConsole })),
);
const PrivacyPage = lazy(() => import("./design/PrivacyPage"));
const TermsPage = lazy(() => import("./design/TermsPage"));
const VerifyEmailPage = lazy(() => import("./pages/AccountFlowPages").then((module) => ({ default: module.VerifyEmailPage })));
const ForgotPasswordPage = lazy(() => import("./pages/AccountFlowPages").then((module) => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./pages/AccountFlowPages").then((module) => ({ default: module.ResetPasswordPage })));
const ActivateInvitationPage = lazy(() => import("./pages/AccountFlowPages").then((module) => ({ default: module.ActivateInvitationPage })));
const MyAlertsPage = lazy(() => import("./pages/CitizenPages").then((module) => ({ default: module.MyAlertsPage })));
const CitizenProfilePage = lazy(() => import("./pages/CitizenPages").then((module) => ({ default: module.CitizenProfilePage })));
const OfflinePage = lazy(() => import("./pages/OfflinePage").then((module) => ({ default: module.OfflinePage })));
const USSDSimulator = lazy(() =>
  import("./components/USSDSimulator").then((module) => ({
    default: module.USSDSimulator,
  })),
);

const queryClient = new QueryClient();

function OfflineQueueSynchronizer() {
  const setConnection = useUiStore((state) => state.setConnection);
  const handleSynced = useCallback((count) => {
    if (count > 0) setConnection("sent");
  }, [setConnection]);
  useOfflineAlertSync(handleSynced);
  return null;
}

function PageFallback() {
  const { t } = useTranslation();
  return (
    <div className="grid min-h-screen place-items-center bg-page text-foreground">
      <Spinner label={t("app.loading")} />
    </div>
  );
}

function ConditionalUSSDSimulator() {
  const { user, role } = useAuth();
  const location = useLocation();
  const allowed = role === "dispatcher" || role === "admin" || role === "super_admin";
  const onOpsPages =
    location.pathname.startsWith("/dashboard") ||
    location.pathname.startsWith("/incidents") ||
    location.pathname.startsWith("/volunteers") ||
    location.pathname.startsWith("/hospitals") ||
    location.pathname.startsWith("/dispatcher") ||
    location.pathname.startsWith("/analytics");

  if (!user || !allowed || !onOpsPages) return null;
  return (
    <Suspense fallback={null}>
      <USSDSimulator />
    </Suspense>
  );
}

function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <main className="grid min-h-screen place-items-center bg-page p-6 text-center text-foreground">
      <div className="grid justify-items-center gap-4">
        <h1 className="text-xl font-bold">{t("errors.notFound")}</h1>
        <a href="/" className="min-h-12 inline-flex items-center text-accent underline">
          {t("navigation.home")}
        </a>
      </div>
    </main>
  );
}

function DispatcherRedirect() {
  const { role } = useAuth();
  return <Navigate to={["super_admin", "admin"].includes(role) ? "/admin" : "/dashboard"} replace />;
}

function AdminAwareDashboard() {
  const { role } = useAuth();
  return ["super_admin", "admin"].includes(role) ? <Navigate to="/admin" replace /> : <WorkspaceLayout><DispatcherDashboardPage /></WorkspaceLayout>;
}

function RoutedApp() {
  return (
    <Router>
      <ErrorBoundary>
        <div className="relative isolate font-sans">
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<HomeAlertPage />} />
              <Route path="/panic" element={<HomeAlertPage />} />
              <Route
                path="/track/:incidentId"
                element={<IncidentTrackingPage />}
              />
              <Route path="/first-aid" element={<FirstAidPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/activate" element={<ActivateInvitationPage />} />
              <Route path="/offline" element={<OfflinePage />} />
              <Route path="/my-alerts" element={<MyAlertsPage />} />
              <Route path="/profile" element={<CitizenProfilePage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/unauthorized" element={<UnauthorizedPage />} />
              <Route path="/volunteer-login" element={<Navigate to="/login" replace />} />
              <Route path="/dispatcher-login" element={<Navigate to="/login" replace />} />
              <Route path="/super-admin" element={<Navigate to="/admin" replace />} />
              <Route
                path="/admin/*"
                element={
                  <RoleGuard roles={["super_admin"]}>
                    <WorkspaceLayout><SuperAdminConsole /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/dispatcher"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <DispatcherRedirect />
                  </RoleGuard>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <AdminAwareDashboard />
                  </RoleGuard>
                }
              />
              <Route
                path="/incidents"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <WorkspaceLayout><DispatcherPage /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteers"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerManagementPage /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/hospitals"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <WorkspaceLayout><HospitalManagementPage /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteer"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteer/active"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteer/history"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteer/profile"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/active"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/volunteer/incidents"
                element={
                  <RoleGuard roles={["volunteer", "admin", "super_admin"]}>
                    <WorkspaceLayout><VolunteerMode /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route
                path="/analytics"
                element={
                  <RoleGuard roles={["dispatcher", "admin", "super_admin"]}>
                    <WorkspaceLayout><AnalyticsPage /></WorkspaceLayout>
                  </RoleGuard>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          <ConditionalUSSDSimulator />
          <PwaInstallPrompt />
        </div>
      </ErrorBoundary>
    </Router>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <NotificationProvider>
          <OfflineQueueSynchronizer />
          <RoutedApp />
        </NotificationProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
