import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/summary',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const role = req.user!.role;

    const [
      { data: athletes },
      { data: teams },
      { data: coaches },
      { data: sports },
      { data: matches },
      { data: tournaments },
      { data: events },
      { data: attendanceRows },
      { data: matchAttRows },
      { data: equipmentRows },
      { data: auditRows },
    ] = await Promise.all([
      db.from('athletes').select('id,status,primary_sport_id,is_archived,created_at').eq('is_archived', false),
      db.from('teams').select('id,name,sport_id,status,is_archived').eq('is_archived', false),
      db.from('coaches').select('id,status,is_archived').eq('is_archived', false),
      db.from('sports').select('id,name,category,is_archived').eq('is_archived', false),
      db
        .from('matches')
        .select('id,sport_id,team_a_id,team_b_id,winner_team_id,scheduled_start,status,verification_status,bracket_slot,score_details')
        .eq('is_archived', false)
        .order('scheduled_start', { ascending: true }),
      db
        .from('tournaments')
        .select('id,name,season,start_date,end_date,status,format')
        .eq('is_archived', false)
        .order('start_date', { ascending: true }),
      db.from('events').select('id,name,start_date,end_date,status').eq('is_archived', false),
      db.from('attendance').select('id,status,recorded_at'),
      db.from('match_attendance').select('id,status,recorded_at'),
      db.from('equipment').select('id,name,total_quantity,available_quantity,damaged_quantity,missing_quantity,status').eq('is_archived', false),
      role === 'super_admin'
        ? db.from('audit_logs').select('id,actor_name,actor_role,module_name,action_type,summary,created_at').order('created_at', { ascending: false }).limit(12)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    const allMatches = (matches || []).filter((m) => !(m.score_details as Record<string, unknown> | null)?.bye);
    const now = Date.now();
    const upcomingMatches = allMatches.filter(
      (m) => ['scheduled', 'live'].includes(m.status) && new Date(m.scheduled_start).getTime() >= now - 86_400_000
    );
    const recentResults = allMatches
      .filter((m) => m.status === 'completed' || m.verification_status === 'verified')
      .slice(-8)
      .reverse();

    const teamById = Object.fromEntries((teams || []).map((t) => [t.id, t]));
    const sportById = Object.fromEntries((sports || []).map((s) => [s.id, s]));

    // Attendance summary
    const combinedAtt = [...(attendanceRows || []), ...(matchAttRows || [])];
    const attCounts = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const a of combinedAtt) {
      const k = String(a.status || '').toLowerCase() as keyof typeof attCounts;
      if (k in attCounts) attCounts[k] += 1;
    }

    // Equipment summary
    const eqSummary = (equipmentRows || []).reduce(
      (acc, e) => {
        acc.total += Number(e.total_quantity || 0);
        acc.available += Number(e.available_quantity || 0);
        acc.damaged += Number(e.damaged_quantity || 0);
        acc.missing += Number(e.missing_quantity || 0);
        return acc;
      },
      { total: 0, available: 0, damaged: 0, missing: 0 }
    );

    // Chart datasets derived strictly from DB rows
    const teamsBySportMap = new Map<string, { teams: number; athletes: number }>();
    for (const sp of sports || []) {
      teamsBySportMap.set(sp.name, { teams: 0, athletes: 0 });
    }
    for (const t of teams || []) {
      const spName = sportById[t.sport_id]?.name || 'General';
      const entry = teamsBySportMap.get(spName) || { teams: 0, athletes: 0 };
      entry.teams += 1;
      teamsBySportMap.set(spName, entry);
    }
    for (const a of athletes || []) {
      const spName = a.primary_sport_id ? sportById[a.primary_sport_id]?.name || 'Unassigned' : 'Unassigned';
      const entry = teamsBySportMap.get(spName) || { teams: 0, athletes: 0 };
      entry.athletes += 1;
      teamsBySportMap.set(spName, entry);
    }
    const teamsBySportChart = [...teamsBySportMap.entries()].map(([name, counts]) => ({
      name,
      teams: counts.teams,
      athletes: counts.athletes,
    }));

    const athletesByStatusMap = new Map<string, number>();
    for (const a of athletes || []) {
      const key = String(a.status || 'ACTIVE').toUpperCase();
      athletesByStatusMap.set(key, (athletesByStatusMap.get(key) || 0) + 1);
    }
    const athletesByStatusChart = [...athletesByStatusMap.entries()].map(([status, count]) => ({ status, count }));

    const matchesByStatusMap = new Map<string, number>();
    for (const m of allMatches) {
      matchesByStatusMap.set(m.status, (matchesByStatusMap.get(m.status) || 0) + 1);
    }
    const matchesStatusChart = [...matchesByStatusMap.entries()].map(([status, value]) => ({ status, value }));

    const trendMap = new Map<string, { month: string; matches: number; attendance: number }>();
    for (const m of allMatches) {
      const key = String(m.scheduled_start || '').slice(0, 7) || 'Current';
      const entry = trendMap.get(key) || { month: key, matches: 0, attendance: 0 };
      entry.matches += 1;
      trendMap.set(key, entry);
    }
    for (const a of combinedAtt) {
      const key = String(a.recorded_at || '').slice(0, 7) || 'Current';
      const entry = trendMap.get(key) || { month: key, matches: 0, attendance: 0 };
      entry.attendance += 1;
      trendMap.set(key, entry);
    }
    const activityTrendChart = [...trendMap.values()].sort((a, b) => a.month.localeCompare(b.month));

    const borrowedEq = Math.max(0, eqSummary.total - eqSummary.available - eqSummary.damaged - eqSummary.missing);
    const equipmentBreakdownChart = [
      { status: 'Available', units: eqSummary.available },
      { status: 'Borrowed', units: borrowedEq },
      { status: 'Damaged', units: eqSummary.damaged },
      { status: 'Missing', units: eqSummary.missing },
    ];

    const entityOverviewChart = [
      { name: 'Athletes', count: (athletes || []).length },
      { name: 'Teams', count: (teams || []).length },
      { name: 'Coaches', count: (coaches || []).length },
      { name: 'Sports', count: (sports || []).length },
      { name: 'Events', count: (events || []).length },
      { name: 'Tournaments', count: (tournaments || []).length },
      { name: 'Matches', count: allMatches.length },
    ];

    const attendanceBreakdownChart = [
      { name: 'Present', value: attCounts.present },
      { name: 'Late', value: attCounts.late },
      { name: 'Excused', value: attCounts.excused },
      { name: 'Absent', value: attCounts.absent },
    ].filter((x) => x.value > 0);

    res.json({
      kpis: {
        totalAthletes: (athletes || []).length,
        totalTeams: (teams || []).length,
        totalCoaches: (coaches || []).length,
        totalSports: (sports || []).length,
        upcomingMatchesCount: upcomingMatches.length,
        upcomingTournamentsCount: (tournaments || []).filter((t) => t.status !== 'completed' && t.status !== 'archived').length,
        attendanceTotal: combinedAtt.length,
        equipmentAvailable: eqSummary.available,
        equipmentTotal: eqSummary.total,
      },
      attendanceSummary: attCounts,
      equipmentSummary: eqSummary,
      upcomingMatches: upcomingMatches.slice(0, 8).map((m) => ({
        ...m,
        sport_name: sportById[m.sport_id]?.name || 'Sport',
        team_a_name: m.team_a_id ? teamById[m.team_a_id]?.name || 'TBD' : 'TBD',
        team_b_name: m.team_b_id ? teamById[m.team_b_id]?.name || 'TBD' : 'TBD',
      })),
      recentResults: recentResults.map((m) => ({
        ...m,
        sport_name: sportById[m.sport_id]?.name || 'Sport',
        team_a_name: m.team_a_id ? teamById[m.team_a_id]?.name || 'TBD' : 'TBD',
        team_b_name: m.team_b_id ? teamById[m.team_b_id]?.name || 'TBD' : 'TBD',
      })),
      upcomingEvents: (events || []).slice(0, 5),
      upcomingTournaments: (tournaments || []).slice(0, 6),
      recentActivities: auditRows || [],
      charts: {
        entityOverview: entityOverviewChart,
        teamsBySport: teamsBySportChart,
        matchesByStatus: matchesStatusChart,
        activityTrend: activityTrendChart,
        attendanceBreakdown: attendanceBreakdownChart,
        equipmentBreakdown: equipmentBreakdownChart,
        athletesByStatus: athletesByStatusChart,
      },
    });
  })
);
