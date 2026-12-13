import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Settings } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';

interface DashboardSummary {
  charts: {
    entityOverview: Array<{ name: string; count: number }>;
    teamsBySport: Array<{ name: string; teams: number; athletes?: number }>;
    matchesByStatus: Array<{ status: string; value: number }>;
    activityTrend: Array<{ month: string; matches: number; attendance: number }>;
    attendanceBreakdown: Array<{ name: string; value: number }>;
    equipmentBreakdown: Array<{ status: string; units: number }>;
    athletesByStatus: Array<{ status: string; count: number }>;
  };
}

const CHART_COLORS = ['#142B4A', '#2563EB', '#F59E0B', '#10B981', '#8B5CF6', '#EC4899'];
const EQUIP_COLORS: Record<string, string> = {
  Available: '#10B981',
  Borrowed: '#2563EB',
  Damaged: '#F59E0B',
  Missing: '#EF4444',
};

function EmptyChart({ message }: { message: string }) {
  return <div className="h-full flex items-center justify-center text-xs font-medium text-slate-400">{message}</div>;
}

export function DashboardPage() {
  const { settings, hasRole } = useAuth();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: () => api.get<DashboardSummary>('/api/dashboard/summary'),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <PageHeader
          title={`${settings.dashboard_header_label || 'SC-SMS'} — Analytics Dashboard`}
          description="Live interactive charts & graphs from Supabase PostgreSQL"
        />
        <div className="grid lg:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="font-bold text-red-800">Unable to load dashboard analytics</p>
        <p className="text-xs text-red-600 mt-1">{error instanceof Error ? error.message : 'Check API connection'}</p>
        <Button variant="primary" className="mt-4" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const charts = data.charts;
  const entityHasData = (charts.entityOverview || []).some((d) => d.count > 0);
  const equipHasData = (charts.equipmentBreakdown || []).some((d) => d.units > 0);
  const attendancePie = charts.attendanceBreakdown || [];
  const matchesPie = (charts.matchesByStatus || []).map((m) => ({ name: m.status, value: m.value }));
  const athleteStatusPie = (charts.athletesByStatus || []).map((a) => ({ name: a.status, value: a.count }));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${settings.dashboard_header_label || 'SC-SMS'} — Analytics Dashboard`}
        description={`${settings.school_name || 'School / College Sports Department'} · Live visual charts & statistical graphs`}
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
              Refresh Charts
            </Button>
          </div>
        }
      />

      {/* Row 1: Primary Bar & Area Graphs */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>System Portfolio Volume</CardTitle>
            <CardDescription>Comparative bar graph of registered athletes, teams, coaches, sports, events &amp; matches</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {!entityHasData ? (
              <EmptyChart message="No portfolio data recorded yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.entityOverview} margin={{ top: 8, right: 12, left: -12, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Total Records" radius={[6, 6, 0, 0]}>
                    {charts.entityOverview.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Monthly Activity Trend</CardTitle>
            <CardDescription>Competition matches vs attendance session volume over time</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {charts.activityTrend.length === 0 ? (
              <EmptyChart message="No match or attendance timeline recorded yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={charts.activityTrend} margin={{ top: 8, right: 12, left: -12, bottom: 10 }}>
                  <defs>
                    <linearGradient id="matchesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#142B4A" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#142B4A" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="attFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="matches" name="Matches" stroke="#142B4A" fill="url(#matchesFill)" strokeWidth={2.5} />
                  <Area type="monotone" dataKey="attendance" name="Attendance Logs" stroke="#F59E0B" fill="url(#attFill)" strokeWidth={2.5} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Sport Participation & Equipment Inventory Graphs */}
      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Teams &amp; Athletes by Sport</CardTitle>
            <CardDescription>Grouped comparison across active sports categories</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {charts.teamsBySport.length === 0 ? (
              <EmptyChart message="No sports or team registrations yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.teamsBySport} margin={{ top: 8, right: 12, left: -12, bottom: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="name"
                    interval={0}
                    tick={{ fontSize: 10 }}
                    tickFormatter={(val: string) => (val.length > 14 ? `${val.slice(0, 12)}…` : val)}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="teams" name="Teams" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="athletes" name="Athletes" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Equipment Stock Condition Graph</CardTitle>
            <CardDescription>Available, borrowed, damaged &amp; missing inventory quantities</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {!equipHasData ? (
              <EmptyChart message="No equipment stock recorded yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={charts.equipmentBreakdown} margin={{ top: 8, right: 12, left: -12, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="units" name="Units" radius={[6, 6, 0, 0]}>
                    {charts.equipmentBreakdown.map((item) => (
                      <Cell key={item.status} fill={EQUIP_COLORS[item.status] || '#2563EB'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Distribution Donut Charts */}
      <div className="grid md:grid-cols-3 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Attendance Distribution</CardTitle>
            <CardDescription>Present, late, excused &amp; absent breakdown</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {attendancePie.length === 0 ? (
              <EmptyChart message="No attendance records logged yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={attendancePie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={3}>
                    {attendancePie.map((_, i) => (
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

        <Card>
          <CardHeader>
            <CardTitle>Match Status Breakdown</CardTitle>
            <CardDescription>Scheduled, live, completed &amp; cancelled matches</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {matchesPie.length === 0 ? (
              <EmptyChart message="No matches scheduled yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={matchesPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={3}>
                    {matchesPie.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[(i + 1) % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Athlete Status Composition</CardTitle>
            <CardDescription>Active, injured, inactive &amp; graduated roster counts</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {athleteStatusPie.length === 0 ? (
              <EmptyChart message="No athletes registered yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={athleteStatusPie} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={72} paddingAngle={3}>
                    {athleteStatusPie.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[(i + 2) % CHART_COLORS.length]} />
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
    </div>
  );
}
