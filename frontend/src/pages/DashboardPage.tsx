import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  Calendar,
  Dumbbell,
  Package,
  RefreshCw,
  Settings,
  Trophy,
  UserCheck,
  Users,
  UsersRound,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { formatDateOnly, formatDateTime } from '@/lib/utils';

interface DashboardSummary {
  kpis: {
    totalAthletes: number;
    totalTeams: number;
    totalCoaches: number;
    totalSports: number;
    upcomingMatchesCount: number;
    upcomingTournamentsCount: number;
    attendanceTotal: number;
    equipmentAvailable: number;
    equipmentTotal: number;
  };
  attendanceSummary: { present: number; absent: number; late: number; excused: number };
  equipmentSummary: { total: number; available: number; damaged: number; missing: number };
  upcomingMatches: Array<{
    id: string;
    sport_name: string;
    team_a_name: string;
    team_b_name: string;
    scheduled_start: string;
    status: string;
    bracket_slot: string | null;
  }>;
  recentResults: Array<{
    id: string;
    sport_name: string;
    team_a_name: string;
    team_b_name: string;
    winner_team_id: string | null;
    verification_status: string;
    score_details?: { team_a_total?: number; team_b_total?: number };
  }>;
  upcomingEvents: Array<{
    id: string;
    name: string;
    start_date: string;
    end_date: string;
    status: string;
  }>;
  upcomingTournaments: Array<{
    id: string;
    name: string;
    season: string;
    start_date: string;
    end_date: string;
    status: string;
    format: string;
  }>;
  recentActivities: Array<{
    id: string;
    actor_name: string | null;
    actor_role: string | null;
    module_name: string;
    action_type: string;
    summary: string | null;
    created_at: string;
  }>;
  charts: {
    teamsBySport: Array<{ name: string; teams: number }>;
    matchesByStatus: Array<{ status: string; value: number }>;
    activityTrend: Array<{ month: string; matches: number; attendance: number }>;
  };
}

const CHART_COLORS = ['#142B4A', '#2563EB', '#F59E0B', '#10B981', '#8B5CF6', '#EC4899'];

export function DashboardPage() {
  const { settings, hasRole } = useAuth();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => api.get<DashboardSummary>('/api/dashboard/summary'),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <PageHeader title="Executive Sports Dashboard" description="Live analytics from Supabase PostgreSQL" />
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="font-bold text-red-800">Unable to load dashboard metrics</p>
        <p className="text-xs text-red-600 mt-1">{error instanceof Error ? error.message : 'Check API connection'}</p>
        <Button variant="primary" className="mt-4" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const statCards = [
    { label: 'Registered Athletes', value: data.kpis.totalAthletes, icon: Users, color: 'bg-blue-50 text-sports' },
    { label: 'Sports Teams', value: data.kpis.totalTeams, icon: UsersRound, color: 'bg-indigo-50 text-navy' },
    { label: 'Active Coaches', value: data.kpis.totalCoaches, icon: UserCheck, color: 'bg-amber-50 text-amber-700' },
    { label: 'Sports Categories', value: data.kpis.totalSports, icon: Dumbbell, color: 'bg-emerald-50 text-emerald-700' },
    { label: 'Upcoming Matches', value: data.kpis.upcomingMatchesCount, icon: Calendar, color: 'bg-sky-50 text-sky-700' },
    { label: 'Active Tournaments', value: data.kpis.upcomingTournamentsCount, icon: Trophy, color: 'bg-orange-50 text-orange-700' },
  ];

  const attendancePie = [
    { name: 'Present', value: data.attendanceSummary.present },
    { name: 'Late', value: data.attendanceSummary.late },
    { name: 'Excused', value: data.attendanceSummary.excused },
    { name: 'Absent', value: data.attendanceSummary.absent },
  ].filter((x) => x.value > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${settings.dashboard_header_label || 'SC-SMS'} — Executive Dashboard`}
        description={`${settings.school_name || 'School / College Sports Department'} · Real-time metrics across athletes, teams, tournaments, attendance & equipment`}
        actions={
          <div className="flex flex-wrap gap-2">
            {hasRole('super_admin') ? (
              <Link to="/settings">
                <Button variant="outline" size="sm">
                  <Settings className="h-4 w-4" />
                  Edit Logos &amp; Header
                </Button>
              </Link>
            ) : null}
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh Data
            </Button>
          </div>
        }
      />

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {statCards.map((c) => {
          const Icon = c.icon;
          return (
            <Card key={c.label} className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${c.color}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                </div>
                <p className="mt-3 text-2xl font-extrabold text-navy">{c.value}</p>
                <p className="text-xs font-medium text-slate-500 mt-0.5">{c.label}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Attendance + Equipment Availability Quick Summary */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase text-slate-400">Attendance Logs</p>
              <p className="text-2xl font-extrabold text-navy mt-1">{data.kpis.attendanceTotal}</p>
              <p className="text-xs text-emerald-700 font-semibold mt-0.5">
                {data.attendanceSummary.present} Present · {data.attendanceSummary.late} Late
              </p>
            </div>
            <Activity className="h-8 w-8 text-sports opacity-80" />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold uppercase text-slate-400">Equipment Available</p>
              <p className="text-2xl font-extrabold text-navy mt-1">
                {data.equipmentSummary.available}{' '}
                <span className="text-sm font-medium text-slate-400">/ {data.equipmentSummary.total}</span>
              </p>
              <p className="text-xs text-amber-700 font-semibold mt-0.5">
                {data.equipmentSummary.damaged} Damaged · {data.equipmentSummary.missing} Missing
              </p>
            </div>
            <Package className="h-8 w-8 text-accent opacity-90" />
          </CardContent>
        </Card>

        <Card className="sm:col-span-2">
          <CardContent className="p-4">
            <p className="text-xs font-bold uppercase text-slate-400">Recent Events &amp; Programs</p>
            {data.upcomingEvents.length === 0 ? (
              <p className="text-xs text-slate-500 mt-2">No upcoming school sports events recorded yet.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                {data.upcomingEvents.map((ev) => (
                  <div key={ev.id} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                    <span className="font-bold text-navy">{ev.name}</span>
                    <span className="text-slate-500 ml-2">{formatDateOnly(ev.start_date)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts Row: Bar, Line, Pie */}
      <div className="grid lg:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Teams per Sport Category</CardTitle>
            <CardDescription>Active teams grouped by registered sport</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {data.charts.teamsBySport.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No team data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.teamsBySport} margin={{ top: 8, right: 8, left: -10, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    interval={0}
                    tick={{ fontSize: 10 }}
                    tickFormatter={(val: string) => (val.length > 14 ? `${val.slice(0, 12)}…` : val)}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="teams" name="Teams" fill="#2563EB" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Activity Trend (Matches &amp; Attendance)</CardTitle>
            <CardDescription>Monthly competition &amp; session volume</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {data.charts.activityTrend.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No activity timeline yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.activityTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="matches" name="Matches" stroke="#142B4A" strokeWidth={2.5} />
                  <Line type="monotone" dataKey="attendance" name="Attendance" stroke="#F59E0B" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Match &amp; Attendance Breakdown</CardTitle>
            <CardDescription>Distribution across statuses</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {(attendancePie.length > 0 ? attendancePie : data.charts.matchesByStatus).length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">No breakdown data yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={
                      attendancePie.length > 0
                        ? attendancePie
                        : data.charts.matchesByStatus.map((m) => ({ name: m.status, value: m.value }))
                    }
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {(attendancePie.length > 0 ? attendancePie : data.charts.matchesByStatus).map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Matches, Recent Results & Tournaments */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming &amp; Live Matches</CardTitle>
            <CardDescription>Scheduled matchups from the competition engine</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {data.upcomingMatches.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No upcoming matches scheduled.</p>
            ) : (
              data.upcomingMatches.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-navy truncate">
                      {m.team_a_name} <span className="text-slate-400 font-normal">vs</span> {m.team_b_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {m.sport_name} {m.bracket_slot ? `· ${m.bracket_slot}` : ''} · {formatDateTime(m.scheduled_start)}
                    </p>
                  </div>
                  <Badge variant={statusVariant(m.status)}>{m.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Official Results</CardTitle>
            <CardDescription>Latest verified match outcomes</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {data.recentResults.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No completed results yet.</p>
            ) : (
              data.recentResults.map((r) => (
                <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-navy">
                      {r.team_a_name} ({r.score_details?.team_a_total ?? 0}) — ({r.score_details?.team_b_total ?? 0}){' '}
                      {r.team_b_name}
                    </p>
                    <p className="text-xs text-slate-500">{r.sport_name}</p>
                  </div>
                  <Badge variant={statusVariant(r.verification_status)}>
                    <Award className="h-3 w-3" />
                    {r.verification_status || 'verified'}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Upcoming Tournaments + Recent System Activity */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Active &amp; Upcoming Tournaments</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {data.upcomingTournaments.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No tournaments found.</p>
            ) : (
              data.upcomingTournaments.map((t) => (
                <div key={t.id} className="py-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-navy">{t.name}</p>
                    <p className="text-xs text-slate-500">
                      {t.season} · {t.format.replaceAll('_', ' ')} · {formatDateOnly(t.start_date)}
                    </p>
                  </div>
                  <Badge variant={statusVariant(t.status)}>{t.status}</Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent System Activities</CardTitle>
            <CardDescription>Audit log stream (visible to Super Administrators)</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100">
            {data.recentActivities.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                No recent audit events shown for your role.
              </p>
            ) : (
              data.recentActivities.map((a) => (
                <div key={a.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-navy">{a.summary || `${a.action_type} in ${a.module_name}`}</p>
                    <p className="text-slate-500">
                      {a.actor_name || 'System'} ({a.actor_role || 'user'}) · {a.module_name}
                    </p>
                  </div>
                  <span className="text-slate-400 whitespace-nowrap">{formatDateTime(a.created_at)}</span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
