import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CheckSquare,
  ChevronRight,
  FileSpreadsheet,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Search,
  Settings,
  ShieldAlert,
  Trophy,
  UserCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { ROLE_LABELS, type CanonicalRole } from '@/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';

export interface NavItem {
  to: string;
  label: string;
  group: 'Core' | 'Competition' | 'Operations' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
  roles?: CanonicalRole[];
}

export function getRoleHomePath(role: CanonicalRole): string {
  if (role === 'student_athlete') return '/events';
  if (role === 'referee') return '/results';
  return '/dashboard';
}

export const NAV_ITEMS: NavItem[] = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    group: 'Core',
    icon: LayoutDashboard,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'equipment_manager', 'medical_staff'],
  },
  {
    to: '/profile',
    label: 'My Profile',
    group: 'Core',
    icon: UserCircle2,
  },
  {
    to: '/athletes',
    label: 'Athlete Management',
    group: 'Core',
    icon: Users,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'medical_staff'],
  },
  {
    to: '/coaches',
    label: 'Coach Management',
    group: 'Core',
    icon: UserCheck,
    roles: ['super_admin', 'sports_coordinator', 'coach'],
  },
  {
    to: '/events',
    label: 'Events',
    group: 'Competition',
    icon: Trophy,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee'],
  },
  {
    to: '/schedules',
    label: 'Game Schedules',
    group: 'Competition',
    icon: CalendarDays,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee', 'equipment_manager', 'medical_staff'],
  },
  {
    to: '/results',
    label: 'Match Scoring',
    group: 'Competition',
    icon: Award,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'referee'],
  },
  {
    to: '/performance',
    label: 'Performance',
    group: 'Competition',
    icon: Activity,
    roles: ['super_admin', 'sports_coordinator', 'coach'],
  },
  {
    to: '/attendance',
    label: 'Attendance',
    group: 'Operations',
    icon: CheckSquare,
    roles: ['super_admin', 'sports_coordinator', 'coach'],
  },
  {
    to: '/equipment',
    label: 'Equipment',
    group: 'Operations',
    icon: Package,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'equipment_manager'],
  },
  {
    to: '/facilities',
    label: 'Facilities',
    group: 'Operations',
    icon: Building2,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'equipment_manager'],
  },
  {
    to: '/medical',
    label: 'Medical Records',
    group: 'Operations',
    icon: HeartPulse,
    roles: ['super_admin', 'medical_staff'],
  },
  {
    to: '/announcements',
    label: 'Announcements',
    group: 'Operations',
    icon: Megaphone,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee', 'equipment_manager', 'medical_staff'],
  },
  {
    to: '/notifications',
    label: 'Notifications',
    group: 'Operations',
    icon: Bell,
  },
  {
    to: '/reports',
    label: 'Reports',
    group: 'Administration',
    icon: BarChart3,
    roles: ['super_admin', 'sports_coordinator', 'coach', 'equipment_manager'],
  },
  {
    to: '/users',
    label: 'User Management',
    group: 'Administration',
    icon: ShieldAlert,
    roles: ['super_admin'],
  },
  {
    to: '/audit-logs',
    label: 'Audit Trail',
    group: 'Administration',
    icon: FileSpreadsheet,
    roles: ['super_admin'],
  },
  {
    to: '/settings',
    label: 'Settings',
    group: 'Administration',
    icon: Settings,
    roles: ['super_admin'],
  },
];

export function RequireRole({
  allowed,
  children,
}: {
  allowed?: CanonicalRole[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (allowed && !allowed.includes(user.role)) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center max-w-lg mx-auto mt-10">
        <ShieldAlert className="h-10 w-10 text-red-600 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-red-900">Restricted Module</h2>
        <p className="text-sm text-red-700 mt-1">
          Your role ({ROLE_LABELS[user.role]}) does not have permission to access this module.
        </p>
        <Link to={getRoleHomePath(user.role)} className="inline-block mt-4">
          <Button variant="primary">Return to Home</Button>
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

export function AppShell() {
  const { user, settings, loading, signOut } = useAuth();
  const { notify } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);

  const visibleNav = useMemo(() => {
    if (!user) return [];
    return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user.role));
  }, [user]);

  const activeNav = useMemo(() => {
    return (
      visibleNav.find((n) => location.pathname.startsWith(n.to)) ||
      NAV_ITEMS.find((n) => location.pathname.startsWith(n.to)) ||
      visibleNav[0] ||
      NAV_ITEMS[0]
    );
  }, [visibleNav, location.pathname]);

  const quickResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (!q) return [];
    return visibleNav.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 6);
  }, [globalQuery, visibleNav]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const loadUnread = async () => {
      try {
        const list = await api.get<Array<{ id: string; is_read: boolean }>>('/api/notifications');
        if (active) {
          setUnreadCount((list || []).filter((n) => !n.is_read).length);
        }
      } catch {
        // Silent
      }
    };
    loadUnread();

    const channel = supabase
      .channel(`scsms-notifications-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${user.id}` },
        (payload) => {
          const rec = payload.new as { title?: string; message?: string };
          setUnreadCount((c) => c + 1);
          notify(rec.title || 'New Notification', rec.message || 'Check your notifications inbox.', 'info');
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user, notify]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-sm font-semibold text-navy">
        Restoring authenticated SC-SMS session...
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  const groups: Array<NavItem['group']> = ['Core', 'Competition', 'Operations', 'Administration'];

  const renderSidebarLinks = (closeOnSelect: boolean) => (
    <nav aria-label="Primary sidebar navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {groups.map((grp) => {
        const items = visibleNav.filter((n) => n.group === grp);
        if (items.length === 0) return null;
        return (
          <div key={grp}>
            <p className="px-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {grp}
            </p>
            <ul className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={() => closeOnSelect && setDrawerOpen(false)}
                      className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-sports text-white shadow-sm'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.to === '/notifications' && unreadCount > 0 ? (
                        <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-navy-900">
                          {unreadCount}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-surface">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-navy text-white shadow-xl no-print">
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4">
          {settings.school_logo_url ? (
            <img
              src={settings.school_logo_url}
              alt="School Logo"
              className="h-10 w-10 rounded-lg object-cover bg-white/10 p-0.5 shrink-0"
            />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-navy-900 font-black text-sm shrink-0">
              {(settings.dashboard_header_label || 'SC').slice(0, 4)}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-extrabold tracking-tight text-white truncate">
              {settings.system_name || 'SC-SMS'}
            </p>
            <p className="text-[11px] text-slate-300 truncate">{settings.school_name}</p>
          </div>
        </div>
        {renderSidebarLinks(false)}
        <div className="border-t border-white/10 p-3 text-xs text-slate-300">
          <div className="flex items-center justify-between">
            <span>AY {settings.academic_year || '2026-2027'}</span>
            <span className="text-accent font-semibold">{settings.semester || '1st Sem'}</span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-navy-900/60"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-navy text-white shadow-2xl h-full">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
              <div className="flex items-center gap-2.5 min-w-0">
                {settings.school_logo_url ? (
                  <img
                    src={settings.school_logo_url}
                    alt="Portal Logo"
                    className="h-9 w-9 rounded-lg object-cover bg-white/10 p-0.5 shrink-0"
                  />
                ) : (
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-navy-900 font-black text-xs shrink-0">
                    {(settings.dashboard_header_label || 'SC').slice(0, 4)}
                  </div>
                )}
                <span className="font-bold truncate">{settings.system_name || settings.dashboard_header_label}</span>
              </div>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {renderSidebarLinks(true)}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3 no-print">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={drawerOpen}
                className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <nav aria-label="Breadcrumb" className="min-w-0">
                <ol className="flex items-center gap-1.5 text-xs text-slate-500">
                  <li className="hidden sm:inline font-bold text-navy-700">
                    {settings.dashboard_header_label || 'SC-SMS'}
                  </li>
                  <ChevronRight className="hidden sm:inline h-3.5 w-3.5 text-slate-400" />
                  <li className="hidden sm:inline font-medium text-slate-500">{activeNav.group}</li>
                  <ChevronRight className="hidden sm:inline h-3.5 w-3.5 text-slate-400" />
                  <li className="font-bold text-navy truncate">{activeNav.label}</li>
                </ol>
              </nav>
            </div>

            <div className="flex items-center gap-3">
              {/* Global module quick search */}
              <div className="relative hidden md:block w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  placeholder="Jump to module..."
                  aria-label="Global module search"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 focus:border-sports focus:bg-white focus:outline-none"
                />
                {quickResults.length > 0 ? (
                  <div className="absolute left-0 right-0 mt-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xl z-40">
                    {quickResults.map((item) => (
                      <button
                        key={item.to}
                        type="button"
                        onClick={() => {
                          setGlobalQuery('');
                          navigate(item.to);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <item.icon className="h-3.5 w-3.5 text-sports" />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <Link
                to="/notifications"
                aria-label="Notifications"
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 hover:text-navy"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-navy-900">
                    {unreadCount}
                  </span>
                ) : null}
              </Link>

              <Link
                to="/profile"
                title="Edit My Profile & Photo"
                className="hidden sm:flex items-center gap-2.5 border-l border-slate-200 pl-3 rounded-lg py-0.5 pr-1 hover:bg-slate-50 transition-colors"
              >
                <div className="text-right leading-tight">
                  <p className="text-xs font-bold text-navy">{user.fullName}</p>
                  <Badge variant="info" className="text-[10px] px-2 py-0 mt-0.5">
                    {ROLE_LABELS[user.role]}
                  </Badge>
                </div>
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={`${user.fullName} profile photo`}
                    className="h-8 w-8 rounded-full object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-navy text-accent text-xs font-black shrink-0">
                    {user.fullName.slice(0, 2).toUpperCase()}
                  </span>
                )}
              </Link>

              <Button
                variant="outline"
                size="sm"
                onClick={() => signOut()}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Logout</span>
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
