import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell, RequireRole, getRoleHomePath } from '@/components/AppShell';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/context/ToastContext';
import { AnnouncementsPage } from '@/pages/AnnouncementsPage';
import { AthletesPage } from '@/pages/AthletesPage';
import { AttendancePage } from '@/pages/AttendancePage';
import { AuditLogsPage } from '@/pages/AuditLogsPage';
import { CoachesPage } from '@/pages/CoachesPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { EquipmentPage } from '@/pages/EquipmentPage';
import { EventsPage } from '@/pages/EventsPage';
import { FacilitiesPage } from '@/pages/FacilitiesPage';
import { LoginPage } from '@/pages/LoginPage';
import { MedicalPage } from '@/pages/MedicalPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { PerformancePage } from '@/pages/PerformancePage';
import { ProfilePage } from '@/pages/ProfilePage';
import { ReportsPage } from '@/pages/ReportsPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { SchedulesPage } from '@/pages/SchedulesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { UsersPage } from '@/pages/UsersPage';

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getRoleHomePath(user.role)} replace />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<AppShell />}>
                <Route path="/" element={<RoleHomeRedirect />} />
                <Route
                  path="/dashboard"
                  element={
                    <RequireRole
                      allowed={[
                        'super_admin',
                        'sports_coordinator',
                        'coach',
                        'equipment_manager',
                        'medical_staff',
                      ]}
                    >
                      <DashboardPage />
                    </RequireRole>
                  }
                />
                <Route path="/profile" element={<ProfilePage />} />
                <Route
                  path="/athletes"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'medical_staff']}>
                      <AthletesPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/teams"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach']}>
                      <Navigate to="/events" replace />
                    </RequireRole>
                  }
                />
                <Route
                  path="/coaches"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach']}>
                      <CoachesPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/sports"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach']}>
                      <Navigate to="/events" replace />
                    </RequireRole>
                  }
                />
                <Route
                  path="/events"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee']}>
                      <EventsPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/tournaments"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee']}>
                      <EventsPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/schedules"
                  element={
                    <RequireRole
                      allowed={[
                        'super_admin',
                        'sports_coordinator',
                        'coach',
                        'student_athlete',
                        'referee',
                        'equipment_manager',
                        'medical_staff',
                      ]}
                    >
                      <SchedulesPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/results"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'referee']}>
                      <ResultsPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/performance"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach']}>
                      <PerformancePage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/attendance"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach']}>
                      <AttendancePage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/equipment"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'equipment_manager']}>
                      <EquipmentPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/facilities"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'equipment_manager']}>
                      <FacilitiesPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/medical"
                  element={
                    <RequireRole allowed={['super_admin', 'medical_staff']}>
                      <MedicalPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/announcements"
                  element={
                    <RequireRole
                      allowed={[
                        'super_admin',
                        'sports_coordinator',
                        'coach',
                        'student_athlete',
                        'referee',
                        'equipment_manager',
                        'medical_staff',
                      ]}
                    >
                      <AnnouncementsPage />
                    </RequireRole>
                  }
                />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route
                  path="/reports"
                  element={
                    <RequireRole allowed={['super_admin', 'sports_coordinator', 'coach', 'equipment_manager']}>
                      <ReportsPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/users"
                  element={
                    <RequireRole allowed={['super_admin']}>
                      <UsersPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/audit-logs"
                  element={
                    <RequireRole allowed={['super_admin']}>
                      <AuditLogsPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <RequireRole allowed={['super_admin']}>
                      <SettingsPage />
                    </RequireRole>
                  }
                />
                <Route path="*" element={<RoleHomeRedirect />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
