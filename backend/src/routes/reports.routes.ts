import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { calculateVerifiedStandings } from '../services/bracketService.js';

export const reportsRouter = Router();

reportsRouter.get(
  '/:reportType',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { reportType } = req.params;
    const from = req.query.from ? String(req.query.from) : '';
    const to = req.query.to ? String(req.query.to) : '';

    // Security check: never return clinical medical records in general reports
    switch (reportType) {
      case 'athlete-registrations': {
        const { data } = await db
          .from('athletes')
          .select('student_id_number,full_name,course,year_level,section,gender,status,created_at,sports:primary_sport_id(name)')
          .eq('is_archived', false)
          .order('last_name');
        return res.json({
          title: 'Athlete Registration Report',
          columns: ['Student ID', 'Full Name', 'Course / Year', 'Section', 'Gender', 'Sport', 'Status', 'Registered'],
          rows: (data || []).map((a) => ({
            'Student ID': a.student_id_number || '-',
            'Full Name': a.full_name,
            'Course / Year': `${a.course || '-'} ${a.year_level || ''}`.trim(),
            Section: a.section || '-',
            Gender: a.gender,
            Sport: (a.sports as { name?: string } | null)?.name || '-',
            Status: a.status,
            Registered: String(a.created_at || '').slice(0, 10),
          })),
        });
      }

      case 'team-rosters': {
        const { data } = await db
          .from('team_members')
          .select('jersey_number,position,is_captain,status,teams(name,division,sports(name)),athletes(full_name,student_id_number)')
          .eq('status', 'active');
        return res.json({
          title: 'Team Roster Report',
          columns: ['Team', 'Sport', 'Division', 'Athlete', 'Student ID', 'Jersey #', 'Position', 'Captain'],
          rows: (data || []).map((r) => {
            const tm = r.teams as { name?: string; division?: string; sports?: { name?: string } } | null;
            const ath = r.athletes as { full_name?: string; student_id_number?: string } | null;
            return {
              Team: tm?.name || '-',
              Sport: tm?.sports?.name || '-',
              Division: tm?.division || '-',
              Athlete: ath?.full_name || '-',
              'Student ID': ath?.student_id_number || '-',
              'Jersey #': r.jersey_number ?? '-',
              Position: r.position || '-',
              Captain: r.is_captain ? 'Yes' : 'No',
            };
          }),
        });
      }

      case 'coach-assignments': {
        const { data } = await db
          .from('team_coaches')
          .select('role_type,assigned_at,coaches(full_name,specialization,years_experience),teams(name,division,sports(name))');
        return res.json({
          title: 'Coach Assignment Report',
          columns: ['Coach', 'Specialization', 'Exp (yrs)', 'Team', 'Sport', 'Role'],
          rows: (data || []).map((r) => {
            const c = r.coaches as { full_name?: string; specialization?: string; years_experience?: number } | null;
            const t = r.teams as { name?: string; division?: string; sports?: { name?: string } } | null;
            return {
              Coach: c?.full_name || '-',
              Specialization: c?.specialization || '-',
              'Exp (yrs)': c?.years_experience ?? 0,
              Team: t?.name || '-',
              Sport: t?.sports?.name || '-',
              Role: r.role_type,
            };
          }),
        });
      }

      case 'tournaments': {
        const { data } = await db
          .from('tournaments')
          .select('name,season,category_name,format,start_date,end_date,status')
          .eq('is_archived', false)
          .order('start_date', { ascending: false });
        return res.json({
          title: 'Tournament Report',
          columns: ['Tournament', 'Season', 'Category', 'Format', 'Start Date', 'End Date', 'Status'],
          rows: (data || []).map((t) => ({
            Tournament: t.name,
            Season: t.season,
            Category: t.category_name,
            Format: t.format,
            'Start Date': t.start_date,
            'End Date': t.end_date,
            Status: t.status,
          })),
        });
      }

      case 'game-schedules': {
        const { data } = await db
          .from('matches')
          .select('bracket_slot,division,scheduled_start,scheduled_end,status,sports(name),venues(name),team_a:team_a_id(name),team_b:team_b_id(name)')
          .eq('is_archived', false)
          .order('scheduled_start');
        const rows = (data || []).filter((m) => {
          const d = String(m.scheduled_start || '').slice(0, 10);
          return (!from || d >= from) && (!to || d <= to);
        });
        return res.json({
          title: 'Game Schedules Report',
          columns: ['Slot', 'Sport', 'Division', 'Matchup', 'Venue', 'Start', 'Status'],
          rows: rows.map((m) => ({
            Slot: m.bracket_slot || '-',
            Sport: (m.sports as { name?: string } | null)?.name || '-',
            Division: m.division,
            Matchup: `${(m.team_a as { name?: string } | null)?.name || 'TBD'} vs ${(m.team_b as { name?: string } | null)?.name || 'TBD'}`,
            Venue: (m.venues as { name?: string } | null)?.name || 'TBD',
            Start: m.scheduled_start,
            Status: m.status,
          })),
        });
      }

      case 'match-results': {
        const { data } = await db
          .from('match_results')
          .select('team_a_score,team_b_score,is_draw,verification_status,verified_at,matches(bracket_slot,division,sports(name),team_a:team_a_id(name),team_b:team_b_id(name),winner:winner_team_id(name))')
          .order('submitted_at', { ascending: false });
        return res.json({
          title: 'Match Results Report',
          columns: ['Match', 'Sport', 'Score', 'Winner', 'Verification Status'],
          rows: (data || []).map((r) => {
            const m = r.matches as {
              bracket_slot?: string;
              sports?: { name?: string };
              team_a?: { name?: string };
              team_b?: { name?: string };
              winner?: { name?: string };
            } | null;
            return {
              Match: `${m?.team_a?.name || 'TBD'} vs ${m?.team_b?.name || 'TBD'} (${m?.bracket_slot || ''})`,
              Sport: m?.sports?.name || '-',
              Score: `${r.team_a_score} - ${r.team_b_score}`,
              Winner: r.is_draw ? 'Draw' : m?.winner?.name || 'Pending',
              'Verification Status': r.verification_status,
            };
          }),
        });
      }

      case 'team-standings': {
        const [{ data: teams }, { data: matches }, { data: results }] = await Promise.all([
          db.from('teams').select('id,name,short_code').eq('is_archived', false),
          db.from('matches').select('*').eq('is_archived', false),
          db.from('match_results').select('*'),
        ]);
        const resMap = new Map(
          (results || []).map((r) => [
            r.match_id,
            {
              team_a_score: Number(r.team_a_score || 0),
              team_b_score: Number(r.team_b_score || 0),
              winner_team_id: r.winner_team_id,
              is_draw: Boolean(r.is_draw),
              verification_status: r.verification_status,
            },
          ])
        );
        const standings = calculateVerifiedStandings(teams || [], matches || [], resMap);
        return res.json({
          title: 'Official Verified Team Standings Report',
          columns: ['Rank', 'Team', 'Played', 'Wins', 'Draws', 'Losses', 'Diff', 'Points'],
          rows: standings.map((s) => ({
            Rank: `#${s.rank}`,
            Team: s.team_name,
            Played: s.played,
            Wins: s.wins,
            Draws: s.draws,
            Losses: s.losses,
            Diff: s.diff,
            Points: s.standings_points,
          })),
        });
      }

      case 'attendance': {
        const [{ data: tr }, { data: mt }] = await Promise.all([
          db.from('attendance').select('status,recorded_at,athletes:player_id(full_name),teams(name)'),
          db.from('match_attendance').select('status,recorded_at,athletes(full_name),teams(name)'),
        ]);
        const all = [
          ...(tr || []).map((x) => ({ type: 'Training', status: x.status, date: x.recorded_at, ath: (x.athletes as { full_name?: string } | null)?.full_name, team: (x.teams as { name?: string } | null)?.name })),
          ...(mt || []).map((x) => ({ type: 'Competition', status: x.status, date: x.recorded_at, ath: (x.athletes as { full_name?: string } | null)?.full_name, team: (x.teams as { name?: string } | null)?.name })),
        ];
        return res.json({
          title: 'Attendance Report',
          columns: ['Athlete', 'Team', 'Activity', 'Status', 'Date'],
          rows: all.map((r) => ({
            Athlete: r.ath || '-',
            Team: r.team || '-',
            Activity: r.type,
            Status: String(r.status || '').toUpperCase(),
            Date: String(r.date || '').slice(0, 10),
          })),
        });
      }

      case 'athlete-performance': {
        const { data } = await db
          .from('performance_records')
          .select('recorded_date,overall_rating,athletes(full_name),sports(name),performance_statistics(stat_label,stat_value,unit)')
          .order('recorded_date', { ascending: false });
        return res.json({
          title: 'Athlete Performance Report',
          columns: ['Date', 'Athlete', 'Sport', 'Rating', 'Metrics Summary'],
          rows: (data || []).map((r) => ({
            Date: r.recorded_date,
            Athlete: (r.athletes as { full_name?: string } | null)?.full_name || '-',
            Sport: (r.sports as { name?: string } | null)?.name || '-',
            Rating: r.overall_rating ?? '-',
            'Metrics Summary': ((r.performance_statistics || []) as Array<{ stat_label: string; stat_value: number; unit: string }>)
              .map((s) => `${s.stat_label}: ${s.stat_value}${s.unit ? ` ${s.unit}` : ''}`)
              .join(', '),
          })),
        });
      }

      case 'equipment-inventory': {
        const { data } = await db.from('equipment').select('*').eq('is_archived', false).order('name');
        return res.json({
          title: 'Equipment Inventory Report',
          columns: ['Item', 'Category', 'Total', 'Available', 'Damaged', 'Missing', 'Condition', 'Status'],
          rows: (data || []).map((e) => ({
            Item: e.name,
            Category: e.category,
            Total: e.total_quantity,
            Available: e.available_quantity,
            Damaged: e.damaged_quantity || 0,
            Missing: e.missing_quantity || 0,
            Condition: e.condition,
            Status: e.status,
          })),
        });
      }

      case 'facility-reservations': {
        const { data } = await db
          .from('facility_reservations')
          .select('title,purpose,start_time,end_time,status,venues(name),teams(name)')
          .order('start_time', { ascending: false });
        return res.json({
          title: 'Facility Reservation Report',
          columns: ['Facility', 'Title', 'Purpose', 'Team', 'Start', 'End', 'Status'],
          rows: (data || []).map((r) => ({
            Facility: (r.venues as { name?: string } | null)?.name || '-',
            Title: r.title,
            Purpose: r.purpose,
            Team: (r.teams as { name?: string } | null)?.name || '-',
            Start: r.start_time,
            End: r.end_time,
            Status: r.status,
          })),
        });
      }

      default:
        throw new AppError(400, `Unsupported report type: ${reportType}`);
    }
  })
);
