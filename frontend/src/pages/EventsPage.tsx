import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Dumbbell,
  GitBranch,
  Layers,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  Users,
  UsersRound,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { TeamBadge } from '@/components/TeamLogo';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';
import { formatDateOnly, formatDateTime, toDatetimeLocalValue } from '@/lib/utils';
import type { Athlete, Coach, Sport, Team } from '@/types';

interface TournamentSummary {
  id: string;
  name: string;
  season: string;
  category_name: string;
  format: 'SINGLE_ELIMINATION' | 'DOUBLE_ELIMINATION' | 'ROUND_ROBIN' | 'KNOCKOUT' | 'HEAT_RACE' | 'MIXED';
  start_date: string;
  end_date: string;
  status: string;
  included_sport_ids: string[];
  included_sports?: Array<{ id: string; name: string }>;
  registered_teams_count?: number;
  description: string | null;
}

interface EventSportItem extends Sport {
  bracket_format?: string;
}

interface TeamRow extends Omit<Team, 'coaches'> {
  sport_name?: string;
  roster_count?: number;
  coaches?: Array<{ team_id: string; role_type: string; coaches?: { id: string; full_name: string } | null }>;
}

interface WorkspaceMatch {
  id: string;
  tournament_id: string;
  sport_id: string;
  venue_id: string | null;
  round_number: number;
  match_number: number;
  bracket_slot: string | null;
  division: string;
  team_a_id: string | null;
  team_b_id: string | null;
  winner_team_id: string | null;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  verification_status?: string;
  team_a?: { id: string; name: string; short_code?: string | null; color_hex?: string | null; logo_url?: string | null } | null;
  team_b?: { id: string; name: string; short_code?: string | null; color_hex?: string | null; logo_url?: string | null } | null;
  sport?: { id: string; name: string } | null;
  venue?: { id: string; name: string } | null;
  result?: { id: string; team_a_score: number; team_b_score: number; is_draw: boolean; verification_status: string; remarks?: string | null } | null;
}

interface WorkspaceRes {
  tournament: TournamentSummary;
  includedSports: EventSportItem[];
  allSports: Sport[];
  teams: TeamRow[];
  matches: WorkspaceMatch[];
}

interface StandingRow {
  rank: number;
  team_id: string;
  team_name: string;
  short_code: string | null;
  logo_url: string | null;
  color_hex: string | null;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  points_for: number;
  points_against: number;
  diff: number;
  awarded_points: number;
  standings_points: number;
}

interface TeamPointRow {
  id: string;
  tournament_id: string;
  sport_id: string;
  team_id: string;
  points: number;
  category: string;
  notes: string | null;
  verification_status: string;
  teams?: { id: string; name: string; short_code?: string | null; logo_url?: string | null; color_hex?: string | null } | null;
}

interface RosterMember {
  id: string;
  team_id: string;
  athlete_id: string;
  jersey_number: number | null;
  position: string | null;
  is_captain: boolean;
  athletes?: Athlete | null;
}

export function EventsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const canManageEvents = hasRole('super_admin', 'sports_coordinator');
  const canManageTeams = hasRole('super_admin', 'sports_coordinator');
  const canViewTeamsTab = hasRole('super_admin', 'sports_coordinator', 'coach');
  const canScore = hasRole('super_admin', 'sports_coordinator', 'referee');

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedSportId, setSelectedSportId] = useState<string>('');
  const [innerTab, setInnerTab] = useState<'schedule' | 'brackets' | 'scores' | 'teams' | 'catalog'>('schedule');

  // Create / Edit Event Modal
  const [eventModal, setEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TournamentSummary | null>(null);
  const [eventForm, setEventForm] = useState({
    name: '',
    season: '2026-2027',
    category_name: 'Collegiate',
    format: 'SINGLE_ELIMINATION' as TournamentSummary['format'],
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    status: 'active',
    description: '',
  });
  const [deleteEventTarget, setDeleteEventTarget] = useState<TournamentSummary | null>(null);

  // Event Sports Catalog Modals
  const [attachSportModal, setAttachSportModal] = useState(false);
  const [attachSportId, setAttachSportId] = useState('');
  const [newSportModal, setNewSportModal] = useState(false);
  const [editingSport, setEditingSport] = useState<Sport | null>(null);
  const [deleteSportTarget, setDeleteSportTarget] = useState<Sport | null>(null);
  const [sportForm, setSportForm] = useState({
    name: '',
    sport_code: '',
    category: 'team_ball_net',
    participant_type: 'team',
    scoring_type: 'points',
    min_players: '5',
    max_players: '15',
    divisionsText: "Men's, Women's, Open",
    statsText: 'points:Points:pts, rebounds:Rebounds:reb, assists:Assists:ast',
    description: '',
  });

  // Event Team Modal (with Logo Upload!)
  const [teamModal, setTeamModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<TeamRow | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [teamForm, setTeamForm] = useState({
    sport_id: '',
    name: '',
    short_code: '',
    division: 'Open',
    color_hex: '#142B4A',
    logo_url: '',
    coach_id: '',
    achievement_summary: '',
    status: 'active' as Team['status'],
  });
  const [deleteTeamTarget, setDeleteTeamTarget] = useState<TeamRow | null>(null);
  const [rosterTeam, setRosterTeam] = useState<TeamRow | null>(null);
  const [memberForm, setMemberForm] = useState({ athlete_id: '', jersey_number: '', position: '', is_captain: false });

  // Bracket Generator State
  const [bracketFormat, setBracketFormat] = useState<'SINGLE_ELIMINATION' | 'DOUBLE_ELIMINATION' | 'ROUND_ROBIN'>('SINGLE_ELIMINATION');
  const [bracketVenueId, setBracketVenueId] = useState('');
  const [bracketStart, setBracketStart] = useState(toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()));
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [confirmOverwriteBracket, setConfirmOverwriteBracket] = useState(false);

  // Quick Match Schedule Modal inside Event
  const [matchModal, setMatchModal] = useState(false);
  const [editingMatch, setEditingMatch] = useState<WorkspaceMatch | null>(null);
  const [deleteMatchTarget, setDeleteMatchTarget] = useState<WorkspaceMatch | null>(null);
  const [matchForm, setMatchForm] = useState({
    venue_id: '',
    team_a_id: '',
    team_b_id: '',
    bracket_slot: '',
    scheduled_start: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
    scheduled_end: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 3600000).toISOString()),
  });

  // Score, Quick Score & Team Points Modals
  const [scoringMatch, setScoringMatch] = useState<WorkspaceMatch | null>(null);
  const [scoreForm, setScoreForm] = useState({ team_a_score: '0', team_b_score: '0', is_draw: false, remarks: '' });
  const [clearScoreTarget, setClearScoreTarget] = useState<WorkspaceMatch | null>(null);
  const [quickMatchModal, setQuickMatchModal] = useState(false);
  const [quickForm, setQuickForm] = useState({
    team_a_id: '',
    team_b_id: '',
    team_a_score: '0',
    team_b_score: '0',
    is_draw: false,
    bracket_slot: 'Quick Match',
    remarks: '',
  });
  const [pointModal, setPointModal] = useState(false);
  const [editingPoint, setEditingPoint] = useState<TeamPointRow | null>(null);
  const [deletePointTarget, setDeletePointTarget] = useState<TeamPointRow | null>(null);
  const [pointForm, setPointForm] = useState({
    team_id: '',
    points: '5',
    category: 'Game Points',
    notes: '',
  });

  // Queries
  const { data: events = [], isLoading: loadingList } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () => api.get<TournamentSummary[]>('/api/tournaments'),
  });

  const { data: workspace, isLoading: loadingWorkspace } = useQuery({
    queryKey: ['event-workspace', selectedEventId],
    queryFn: () => api.get<WorkspaceRes>(`/api/tournaments/${selectedEventId}/workspace`),
    enabled: Boolean(selectedEventId),
  });

  const activeSportId = useMemo(() => {
    const list = workspace?.includedSports || [];
    if (selectedSportId && list.some((s) => s.id === selectedSportId)) return selectedSportId;
    return list[0]?.id || '';
  }, [workspace, selectedSportId]);

  const { data: standings = [] } = useQuery({
    queryKey: ['event-standings', selectedEventId, activeSportId],
    queryFn: () =>
      api.get<StandingRow[]>(
        `/api/standings?tournament_id=${selectedEventId}${activeSportId ? `&sport_id=${activeSportId}` : ''}`
      ),
    enabled: Boolean(selectedEventId),
  });

  const { data: teamPoints = [] } = useQuery({
    queryKey: ['event-team-points', selectedEventId, activeSportId],
    queryFn: () =>
      api.get<TeamPointRow[]>(
        `/api/team-points?tournament_id=${selectedEventId}${activeSportId ? `&sport_id=${activeSportId}` : ''}`
      ),
    enabled: Boolean(selectedEventId),
  });

  // Optional coordinator catalogs (never called for Athlete / Scorekeeper!)
  const { data: coaches = [] } = useQuery({
    queryKey: ['coaches'],
    queryFn: () => api.get<Coach[]>('/api/coaches'),
    enabled: canViewTeamsTab,
  });
  const { data: athletes = [] } = useQuery({
    queryKey: ['athletes'],
    queryFn: () => api.get<Athlete[]>('/api/athletes'),
    enabled: canManageTeams,
  });
  const { data: facData } = useQuery({
    queryKey: ['facilities'],
    queryFn: () => api.get<{ venues: Array<{ id: string; name: string }> }>('/api/facilities'),
    enabled: canManageEvents || canScore,
  });
  const { data: roster = [], isLoading: loadingRoster } = useQuery({
    queryKey: ['team-roster', rosterTeam?.id],
    queryFn: () => api.get<RosterMember[]>(`/api/teams/${rosterTeam?.id}/members`),
    enabled: Boolean(rosterTeam?.id) && canViewTeamsTab,
  });

  const sportTeams = useMemo(
    () => (workspace?.teams || []).filter((t) => !activeSportId || t.sport_id === activeSportId),
    [workspace, activeSportId]
  );

  const sportMatches = useMemo(
    () => (workspace?.matches || []).filter((m) => !activeSportId || m.sport_id === activeSportId),
    [workspace, activeSportId]
  );

  const roundsGrouped = useMemo(() => {
    const map = new Map<number, WorkspaceMatch[]>();
    for (const m of sportMatches) {
      const list = map.get(m.round_number) || [];
      list.push(m);
      map.set(m.round_number, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [sportMatches]);

  // Mutations
  const saveEvent = useMutation({
    mutationFn: () => {
      if (editingEvent) return api.patch(`/api/tournaments/${editingEvent.id}`, eventForm);
      return api.post('/api/tournaments', { ...eventForm, included_sport_ids: [] });
    },
    onSuccess: (created: unknown) => {
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      notify(editingEvent ? 'Event updated' : 'Event created cleanly');
      setEventModal(false);
      if (!editingEvent && (created as { id?: string })?.id) {
        setSelectedEventId((created as { id: string }).id);
        setInnerTab('catalog');
      }
    },
    onError: (err) => notify('Event error', err instanceof Error ? err.message : 'Unable to save event', 'error'),
  });

  const deleteEvent = useMutation({
    mutationFn: (id: string) => api.delete(`/api/tournaments/${id}?permanent=true`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify('Event deleted permanently');
      setDeleteEventTarget(null);
      setSelectedEventId(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Unable to delete event', 'error'),
  });

  const attachSport = useMutation({
    mutationFn: (sid: string) => api.post(`/api/tournaments/${selectedEventId}/sports`, { sport_id: sid }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      notify('Sport added to this event');
      setAttachSportModal(false);
    },
    onError: (err) => notify('Error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const createAndAttachSport = useMutation({
    mutationFn: async () => {
      const divisions = sportForm.divisionsText.split(',').map((s) => s.trim()).filter(Boolean);
      const stat_schema = sportForm.statsText
        .split(',')
        .map((entry) => {
          const [key, label, unit] = entry.split(':').map((x) => x.trim());
          if (!key) return null;
          return { key: key.toLowerCase().replace(/\s+/g, '_'), label: label || key, unit: unit || '' };
        })
        .filter((x): x is { key: string; label: string; unit: string } => Boolean(x));

      const payload = {
        name: sportForm.name,
        sport_code: sportForm.sport_code || null,
        category: sportForm.category,
        participant_type: sportForm.participant_type,
        scoring_type: sportForm.scoring_type,
        min_players: Number(sportForm.min_players || 1),
        max_players: Number(sportForm.max_players || 15),
        divisions: divisions.length ? divisions : ['Open'],
        stat_schema: stat_schema.length ? stat_schema : [{ key: 'points', label: 'Points', unit: 'pts' }],
        description: sportForm.description || null,
      };
      if (editingSport) {
        return api.patch<Sport>(`/api/sports/${editingSport.id}`, payload);
      }
      const created = await api.post<Sport>('/api/sports', payload);
      await api.post(`/api/tournaments/${selectedEventId}/sports`, { sport_id: created.id });
      return created;
    },
    onSuccess: (saved) => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      qc.invalidateQueries({ queryKey: ['sports'] });
      setSelectedSportId(saved.id);
      notify(editingSport ? `Updated "${saved.name}"` : `Created "${saved.name}" & added to event`);
      setNewSportModal(false);
      setEditingSport(null);
    },
    onError: (err) => notify('Sport error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const detachSport = useMutation({
    mutationFn: (sportId: string) => api.delete(`/api/tournaments/${selectedEventId}/sports/${sportId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      notify('Sport removed from this event');
      setDeleteSportTarget(null);
    },
  });

  const deleteSportPermanently = useMutation({
    mutationFn: (sportId: string) => api.delete(`/api/sports/${sportId}?permanent=true`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      qc.invalidateQueries({ queryKey: ['sports'] });
      notify('Sport permanently deleted');
      setDeleteSportTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Sport has linked matches/teams', 'error'),
  });

  const saveTeam = useMutation({
    mutationFn: () => {
      const payload = {
        ...teamForm,
        tournament_id: selectedEventId!,
        sport_id: teamForm.sport_id || activeSportId,
        logo_url: teamForm.logo_url || null,
        coach_id: teamForm.coach_id || null,
        short_code: teamForm.short_code || null,
        achievement_summary: teamForm.achievement_summary || null,
      };
      if (editingTeam) return api.patch(`/api/teams/${editingTeam.id}`, payload);
      return api.post('/api/teams', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      notify(editingTeam ? 'Team updated cleanly' : 'Team registered with logo cleanly');
      setTeamModal(false);
    },
    onError: (err) => notify('Team error', err instanceof Error ? err.message : 'Unable to save team', 'error'),
  });

  const archiveTeam = useMutation({
    mutationFn: (id: string) => api.delete(`/api/teams/${id}?permanent=true`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      notify('Team deleted from event');
      setDeleteTeamTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Unable to delete team', 'error'),
  });

  const addRosterMember = useMutation({
    mutationFn: () =>
      api.post(`/api/teams/${rosterTeam?.id}/members`, {
        athlete_id: memberForm.athlete_id,
        jersey_number: memberForm.jersey_number ? Number(memberForm.jersey_number) : null,
        position: memberForm.position || null,
        is_captain: memberForm.is_captain,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-roster', rosterTeam?.id] });
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      setMemberForm({ athlete_id: '', jersey_number: '', position: '', is_captain: false });
      notify('Athlete assigned to roster');
    },
    onError: (err) => notify('Roster conflict', err instanceof Error ? err.message : 'Unable to assign', 'error'),
  });

  const removeRosterMember = useMutation({
    mutationFn: (athleteId: string) => api.delete(`/api/teams/${rosterTeam?.id}/members/${athleteId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-roster', rosterTeam?.id] });
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      notify('Player removed from roster');
    },
  });

  const generateBracket = useMutation({
    mutationFn: () =>
      api.post(`/api/tournaments/${selectedEventId}/brackets/generate`, {
        sport_id: activeSportId,
        format: bracketFormat,
        team_ids: selectedTeamIds,
        venue_id: bracketVenueId || null,
        start_time: new Date(bracketStart).toISOString(),
        clear_existing: true,
      }),
    onSuccess: (res: unknown) => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      const data = res as { created_count?: number };
      notify('Bracket generated cleanly', `${data?.created_count ?? 0} bracket matches saved.`);
      setConfirmOverwriteBracket(false);
    },
    onError: (err) => notify('Bracket error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const scheduleSingleMatch = useMutation({
    mutationFn: () => {
      const payload = {
        tournament_id: selectedEventId!,
        sport_id: activeSportId,
        venue_id: matchForm.venue_id || null,
        team_a_id: matchForm.team_a_id || null,
        team_b_id: matchForm.team_b_id || null,
        bracket_slot: matchForm.bracket_slot || null,
        scheduled_start: new Date(matchForm.scheduled_start).toISOString(),
        scheduled_end: new Date(matchForm.scheduled_end).toISOString(),
      };
      if (editingMatch) return api.patch(`/api/schedules/${editingMatch.id}`, payload);
      return api.post('/api/schedules', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      notify(editingMatch ? 'Match updated cleanly' : 'Match scheduled cleanly');
      setMatchModal(false);
      setEditingMatch(null);
    },
    onError: (err) => notify('Conflict / Schedule Error', err instanceof Error ? err.message : 'Conflict detected', 'error'),
  });

  const deleteMatch = useMutation({
    mutationFn: (matchId: string) => api.delete(`/api/schedules/${matchId}?permanent=true`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      notify('Match deleted');
      setDeleteMatchTarget(null);
    },
  });

  const submitScore = useMutation({
    mutationFn: () =>
      api.post(`/api/matches/${scoringMatch?.id}/result`, {
        team_a_score: Number(scoreForm.team_a_score),
        team_b_score: Number(scoreForm.team_b_score),
        is_draw: scoreForm.is_draw,
        remarks: scoreForm.remarks || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify('Match score saved', 'Standings recalculated with live score.');
      setScoringMatch(null);
    },
    onError: (err) => notify('Score error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const quickMatchMutation = useMutation({
    mutationFn: () =>
      api.post('/api/matches/quick-score', {
        tournament_id: selectedEventId!,
        sport_id: activeSportId,
        ...quickForm,
        team_a_score: Number(quickForm.team_a_score),
        team_b_score: Number(quickForm.team_b_score),
        remarks: quickForm.remarks || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify('Match score recorded!', 'Standings recalculated cleanly.');
      setQuickMatchModal(false);
    },
    onError: (err) => notify('Quick score error', err instanceof Error ? err.message : 'Unable to record score', 'error'),
  });

  const verifyScore = useMutation({
    mutationFn: ({ matchId, decision }: { matchId: string; decision: 'verified' | 'disputed' }) =>
      api.post(`/api/matches/${matchId}/verify`, { decision }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify('Result verification updated cleanly');
    },
  });

  const clearMatchScore = useMutation({
    mutationFn: (matchId: string) => api.delete(`/api/matches/${matchId}/result`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-workspace', selectedEventId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['schedules'] });
      notify('Match score cleared');
      setClearScoreTarget(null);
    },
  });

  const saveTeamPoints = useMutation({
    mutationFn: () => {
      if (editingPoint) {
        return api.patch(`/api/team-points/${editingPoint.id}`, {
          points: Number(pointForm.points),
          category: pointForm.category,
          notes: pointForm.notes || null,
        });
      }
      return api.post('/api/team-points', {
        tournament_id: selectedEventId!,
        sport_id: activeSportId,
        team_id: pointForm.team_id,
        points: Number(pointForm.points),
        category: pointForm.category,
        notes: pointForm.notes || null,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-team-points', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['team-points'] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify(editingPoint ? 'Team points updated' : 'Team points awarded!');
      setPointModal(false);
      setEditingPoint(null);
    },
    onError: (err) => notify('Points error', err instanceof Error ? err.message : 'Unable to save points', 'error'),
  });

  const deleteTeamPoint = useMutation({
    mutationFn: (id: string) => api.delete(`/api/team-points/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-team-points', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['event-standings', selectedEventId, activeSportId] });
      qc.invalidateQueries({ queryKey: ['team-points'] });
      qc.invalidateQueries({ queryKey: ['standings'] });
      notify('Team point entry deleted');
      setDeletePointTarget(null);
    },
  });

  const handleTeamLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const url = await uploadPublicMedia('teams', file);
      setTeamForm((f) => ({ ...f, logo_url: url }));
      notify('Team logo uploaded');
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage failed', 'error');
    } finally {
      setUploadingLogo(false);
    }
  };

  /* ==================== VIEW 1: CREATED EVENTS DIRECTORY ==================== */
  if (!selectedEventId) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Sports Events Workspace"
          description="Click any created Event below to view or manage its Sports Catalog, Team Logos & Registrations, Brackets, Schedules & Scoring."
          actions={
            canManageEvents ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingEvent(null);
                  setEventModal(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Create Event
              </Button>
            ) : null
          }
        />

        {loadingList ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-44 rounded-2xl border border-slate-200 bg-white animate-pulse" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <Card>
            <CardContent className="p-10 text-center">
              <Trophy className="h-10 w-10 text-slate-300 mx-auto mb-3" />
              <p className="font-bold text-navy">No Created Events Yet</p>
              <p className="text-xs text-slate-500 mt-1">
                {canManageEvents
                  ? 'Click Create Event to add an athletic meet, add its sports catalog, and register teams with logos.'
                  : 'Events created by your Sports Coordinator will appear here once published.'}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
            {events.map((ev) => (
              <Card
                key={ev.id}
                className="group hover:shadow-lg hover:border-sports/50 transition-all flex flex-col justify-between"
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant={statusVariant(ev.status)}>{ev.status.toUpperCase()}</Badge>
                    <span className="text-xs font-semibold text-slate-400">{ev.season}</span>
                  </div>
                  <CardTitle className="mt-2 text-lg group-hover:text-sports transition-colors">{ev.name}</CardTitle>
                  <CardDescription>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatDateOnly(ev.start_date)} – {formatDateOnly(ev.end_date)}
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-1.5">
                    {(ev.included_sports || []).length > 0 ? (
                      ev.included_sports!.map((sp) => (
                        <Badge key={sp.id} variant="info">
                          {sp.name}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-slate-400">No sports configured yet</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="text-xs font-semibold text-slate-500">
                      {(ev.included_sports || []).length} Sport(s) · {ev.registered_teams_count || 0} Team(s)
                    </span>
                    <div className="flex items-center gap-1.5">
                      {canManageEvents ? (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Edit ${ev.name}`}
                            onClick={() => {
                              setEditingEvent(ev);
                              setEventForm({
                                name: ev.name,
                                season: ev.season,
                                category_name: ev.category_name,
                                format: ev.format,
                                start_date: ev.start_date,
                                end_date: ev.end_date,
                                status: ev.status,
                                description: ev.description || '',
                              });
                              setEventModal(true);
                            }}
                          >
                            <Pencil className="h-4 w-4 text-sports" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${ev.name}`}
                            onClick={() => setDeleteEventTarget(ev)}
                          >
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        </>
                      ) : null}
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setSelectedEventId(ev.id);
                          setSelectedSportId('');
                          setInnerTab('schedule');
                        }}
                      >
                        Open Event
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <ModalDialog open={eventModal} onOpenChange={setEventModal} title={editingEvent ? 'Edit Event' : 'Create Sports Event'}>
          <form onSubmit={(e) => { e.preventDefault(); saveEvent.mutate(); }} className="space-y-4">
            <FormField id="ev-w-name" label="Event Title" required>
              <Input
                id="ev-w-name"
                required
                value={eventForm.name}
                onChange={(e) => setEventForm({ ...eventForm, name: e.target.value })}
                placeholder="e.g. ACLC Palaro 2027"
              />
            </FormField>
            <div className="grid sm:grid-cols-3 gap-3">
              <FormField id="ev-w-season" label="Season" required>
                <Input id="ev-w-season" required value={eventForm.season} onChange={(e) => setEventForm({ ...eventForm, season: e.target.value })} />
              </FormField>
              <FormField id="ev-w-div" label="Division / Level">
                <Input id="ev-w-div" value={eventForm.category_name} onChange={(e) => setEventForm({ ...eventForm, category_name: e.target.value })} />
              </FormField>
              <FormField id="ev-w-fmt" label="Default Format">
                <Select
                  id="ev-w-fmt"
                  value={eventForm.format}
                  onChange={(e) => setEventForm({ ...eventForm, format: e.target.value as TournamentSummary['format'] })}
                >
                  <option value="SINGLE_ELIMINATION">Single Elimination</option>
                  <option value="DOUBLE_ELIMINATION">Double Elimination</option>
                  <option value="ROUND_ROBIN">Round Robin</option>
                  <option value="MIXED">Mixed Multi-Sport</option>
                </Select>
              </FormField>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <FormField id="ev-w-s" label="Start Date" required>
                <Input id="ev-w-s" type="date" required value={eventForm.start_date} onChange={(e) => setEventForm({ ...eventForm, start_date: e.target.value })} />
              </FormField>
              <FormField id="ev-w-e" label="End Date" required>
                <Input id="ev-w-e" type="date" required value={eventForm.end_date} onChange={(e) => setEventForm({ ...eventForm, end_date: e.target.value })} />
              </FormField>
              <FormField id="ev-w-st" label="Status">
                <Select id="ev-w-st" value={eventForm.status} onChange={(e) => setEventForm({ ...eventForm, status: e.target.value })}>
                  <option value="upcoming">Upcoming</option>
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                </Select>
              </FormField>
            </div>
            <FormField id="ev-w-desc" label="Description">
              <Textarea id="ev-w-desc" value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} />
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEventModal(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={saveEvent.isPending}>
                {saveEvent.isPending ? 'Saving...' : editingEvent ? 'Save Event' : 'Create Event & Open'}
              </Button>
            </div>
          </form>
        </ModalDialog>

        <ConfirmDialog
          open={Boolean(deleteEventTarget)}
          onOpenChange={(v) => !v && setDeleteEventTarget(null)}
          title="Delete Event"
          message={`Permanently delete "${deleteEventTarget?.name}" and its event mappings?`}
          confirmLabel="Delete Event"
          loading={deleteEvent.isPending}
          onConfirm={() => {
            if (deleteEventTarget) deleteEvent.mutate(deleteEventTarget.id);
          }}
        />
      </div>
    );
  }

  /* ==================== VIEW 2: INSIDE A SPECIFIC CLICKED EVENT ==================== */
  const currentEvent = workspace?.tournament;
  const eventSports = workspace?.includedSports || [];
  const availableToAttach = (workspace?.allSports || []).filter((sp) => !eventSports.some((es) => es.id === sp.id));
  const activeSportObj = eventSports.find((s) => s.id === activeSportId) || null;

  const teamColumns: ColumnDef<TeamRow>[] = [
    {
      key: 'name',
      header: 'Team & Logo',
      sortable: true,
      render: (t) => (
        <div className="flex items-center gap-3">
          <TeamBadge name={t.name} shortCode={t.short_code} colorHex={t.color_hex} logoUrl={t.logo_url} />
          <div>
            <p className="font-bold text-navy">{t.name}</p>
            <p className="text-xs text-slate-500">{t.division}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'coaches',
      header: 'Assigned Coach(es)',
      render: (t) =>
        t.coaches && t.coaches.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {t.coaches.map((c, idx) => (
              <Badge key={idx} variant="info">
                {c.coaches?.full_name || 'Coach'}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-400">Unassigned</span>
        ),
    },
    {
      key: 'roster_count',
      header: 'Roster',
      render: (t) => (
        <Button variant="outline" size="sm" onClick={() => setRosterTeam(t)}>
          <Users className="h-3.5 w-3.5" /> {t.roster_count ?? 0} Players
        </Button>
      ),
    },
    { key: 'status', header: 'Status', render: (t) => <Badge variant={statusVariant(t.status)}>{t.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) =>
        canManageTeams ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Edit ${t.name}`}
              onClick={() => {
                setEditingTeam(t);
                setTeamForm({
                  sport_id: t.sport_id,
                  name: t.name,
                  short_code: t.short_code || '',
                  division: t.division || 'Open',
                  color_hex: t.color_hex || '#142B4A',
                  logo_url: t.logo_url || '',
                  coach_id: t.coaches?.[0]?.coaches?.id || t.coach_id || '',
                  achievement_summary: t.achievement_summary || '',
                  status: t.status,
                });
                setTeamModal(true);
              }}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={`Delete ${t.name}`} onClick={() => setDeleteTeamTarget(t)}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Event Breadcrumb Banner */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setSelectedEventId(null);
              setSelectedSportId('');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-sports hover:underline mb-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to All Created Events
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-extrabold text-navy">{currentEvent?.name || 'Loading Event...'}</h1>
            {currentEvent ? <Badge variant={statusVariant(currentEvent.status)}>{currentEvent.status}</Badge> : null}
          </div>
          {currentEvent ? (
            <p className="text-xs text-slate-500">
              Season {currentEvent.season} · {formatDateOnly(currentEvent.start_date)} – {formatDateOnly(currentEvent.end_date)} ·{' '}
              {eventSports.length} Sport(s) · {(workspace?.teams || []).length} Registered Team(s)
            </p>
          ) : null}
        </div>
        {canManageEvents && currentEvent ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingEvent(currentEvent);
                setEventForm({
                  name: currentEvent.name,
                  season: currentEvent.season,
                  category_name: currentEvent.category_name,
                  format: currentEvent.format,
                  start_date: currentEvent.start_date,
                  end_date: currentEvent.end_date,
                  status: currentEvent.status,
                  description: currentEvent.description || '',
                });
                setEventModal(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" /> Edit Event
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setDeleteEventTarget(currentEvent)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete Event
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setTeamForm({
                  sport_id: activeSportId,
                  name: '',
                  short_code: '',
                  division: 'Open',
                  color_hex: '#142B4A',
                  logo_url: '',
                  coach_id: '',
                  achievement_summary: '',
                  status: 'active',
                });
                setEditingTeam(null);
                setTeamModal(true);
              }}
              disabled={!activeSportId}
            >
              <Plus className="h-3.5 w-3.5" /> Register Team
            </Button>
          </div>
        ) : null}
      </div>

      {/* Sport Selector Scoped Inside This Event */}
      <Card>
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500 mr-1">
              Select Sport in Event:
            </span>
            {eventSports.length === 0 ? (
              <span className="text-xs text-amber-700 font-semibold">
                No sports added to this event yet — open Sports Catalog tab to add sports.
              </span>
            ) : (
              eventSports.map((sp) => {
                const countTeams = (workspace?.teams || []).filter((t) => t.sport_id === sp.id).length;
                const active = activeSportId === sp.id;
                return (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      setSelectedSportId(sp.id);
                      setSelectedTeamIds([]);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                      active
                        ? 'border-navy bg-navy text-white shadow-sm'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Dumbbell className="h-3.5 w-3.5" />
                    <span>{sp.name}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'}`}>
                      {countTeams}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {canManageEvents ? (
            <Button size="sm" variant="outline" onClick={() => setInnerTab('catalog')}>
              <Dumbbell className="h-3.5 w-3.5" />
              Manage Event Sports Catalog
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {/* Scoped Event Inner Navigation Tabs (RBAC Controlled) */}
      <div role="tablist" aria-label="Selected event modules" className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={innerTab === 'schedule'}
          onClick={() => setInnerTab('schedule')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            innerTab === 'schedule' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Calendar className="h-4 w-4" />
          Schedule ({sportMatches.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={innerTab === 'brackets'}
          onClick={() => setInnerTab('brackets')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            innerTab === 'brackets' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Layers className="h-4 w-4" />
          Bracketing
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={innerTab === 'scores'}
          onClick={() => setInnerTab('scores')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            innerTab === 'scores' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Award className="h-4 w-4" />
          Scores &amp; Standings
        </button>
        {canViewTeamsTab ? (
          <button
            type="button"
            role="tab"
            aria-selected={innerTab === 'teams'}
            onClick={() => setInnerTab('teams')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              innerTab === 'teams' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <UsersRound className="h-4 w-4" />
            Teams &amp; Logos ({sportTeams.length})
          </button>
        ) : null}
        {canManageEvents ? (
          <button
            type="button"
            role="tab"
            aria-selected={innerTab === 'catalog'}
            onClick={() => setInnerTab('catalog')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
              innerTab === 'catalog' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Dumbbell className="h-4 w-4" />
            Sports Catalog ({eventSports.length})
          </button>
        ) : null}
      </div>

      {loadingWorkspace ? (
        <p className="text-sm text-slate-500 py-8 text-center">Loading selected event workspace...</p>
      ) : (
        <>
          {/* TAB 1: SCHEDULE FOR SELECTED EVENT + SPORT */}
          {innerTab === 'schedule' ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>{activeSportObj ? `${activeSportObj.name} — Match Schedule` : 'Match Schedule'}</CardTitle>
                  <CardDescription>Matches scoped strictly to this event &amp; selected sport</CardDescription>
                </div>
                {canManageEvents && activeSportId ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setEditingMatch(null);
                      setMatchForm({
                        venue_id: '',
                        team_a_id: '',
                        team_b_id: '',
                        bracket_slot: '',
                        scheduled_start: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
                        scheduled_end: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 3600000).toISOString()),
                      });
                      setMatchModal(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Schedule Match
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="divide-y divide-slate-100">
                {sportMatches.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No scheduled matches for {activeSportObj?.name || 'this sport'} yet.
                  </p>
                ) : (
                  sportMatches.map((m) => (
                    <div key={m.id} className="py-3.5 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-3 min-w-0">
                        <div className="flex items-center gap-2">
                          <TeamBadge
                            name={m.team_a?.name || 'TBD'}
                            shortCode={m.team_a?.short_code}
                            colorHex={m.team_a?.color_hex}
                            logoUrl={m.team_a?.logo_url}
                            size="sm"
                          />
                          <span className="font-bold text-navy text-sm">{m.team_a?.name || 'TBD'}</span>
                        </div>
                        <span className="text-xs font-extrabold text-slate-400">VS</span>
                        <div className="flex items-center gap-2">
                          <TeamBadge
                            name={m.team_b?.name || 'TBD'}
                            shortCode={m.team_b?.short_code}
                            colorHex={m.team_b?.color_hex}
                            logoUrl={m.team_b?.logo_url}
                            size="sm"
                          />
                          <span className="font-bold text-navy text-sm">{m.team_b?.name || 'TBD'}</span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="text-slate-500">
                          {m.bracket_slot ? `${m.bracket_slot} · ` : ''}
                          {m.venue?.name || 'Venue TBD'} · {formatDateTime(m.scheduled_start)}
                        </span>
                        <Badge variant={statusVariant(m.status)}>{m.status}</Badge>
                        {m.result ? (
                          <span className="font-extrabold text-navy bg-slate-100 px-2.5 py-1 rounded-md">
                            {m.result.team_a_score} – {m.result.team_b_score}
                          </span>
                        ) : null}
                        {canScore && m.team_a && m.team_b ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setScoringMatch(m);
                              setScoreForm({
                                team_a_score: String(m.result?.team_a_score ?? 0),
                                team_b_score: String(m.result?.team_b_score ?? 0),
                                is_draw: Boolean(m.result?.is_draw),
                                remarks: m.result?.remarks || '',
                              });
                            }}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            Update Score
                          </Button>
                        ) : null}
                        {canManageEvents ? (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Edit match"
                              onClick={() => {
                                setEditingMatch(m);
                                setMatchForm({
                                  venue_id: m.venue_id || '',
                                  team_a_id: m.team_a_id || '',
                                  team_b_id: m.team_b_id || '',
                                  bracket_slot: m.bracket_slot || '',
                                  scheduled_start: toDatetimeLocalValue(m.scheduled_start),
                                  scheduled_end: toDatetimeLocalValue(m.scheduled_end),
                                });
                                setMatchModal(true);
                              }}
                            >
                              <Pencil className="h-4 w-4 text-sports" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Delete match"
                              onClick={() => setDeleteMatchTarget(m)}
                            >
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 2: BRACKETING FOR SELECTED EVENT + SPORT */}
          {innerTab === 'brackets' ? (
            <Card>
              <CardHeader>
                <CardTitle>{activeSportObj ? `${activeSportObj.name} — Tournament Bracket` : 'Tournament Bracket'}</CardTitle>
                <CardDescription>Per-sport elimination or round-robin fixture tree inside {currentEvent?.name}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {canManageEvents && activeSportId ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                    <div className="grid sm:grid-cols-3 gap-3">
                      <FormField id="ev-br-fmt" label="Bracket Format">
                        <Select
                          id="ev-br-fmt"
                          value={bracketFormat}
                          onChange={(e) => setBracketFormat(e.target.value as typeof bracketFormat)}
                        >
                          <option value="SINGLE_ELIMINATION">Single Elimination</option>
                          <option value="DOUBLE_ELIMINATION">Double Elimination</option>
                          <option value="ROUND_ROBIN">Round Robin</option>
                        </Select>
                      </FormField>
                      <FormField id="ev-br-ven" label="Default Venue">
                        <Select id="ev-br-ven" value={bracketVenueId} onChange={(e) => setBracketVenueId(e.target.value)}>
                          <option value="">Venue TBD</option>
                          {(facData?.venues || []).map((v) => (
                            <option key={v.id} value={v.id}>{v.name}</option>
                          ))}
                        </Select>
                      </FormField>
                      <FormField id="ev-br-start" label="Start Date & Time">
                        <Input id="ev-br-start" type="datetime-local" value={bracketStart} onChange={(e) => setBracketStart(e.target.value)} />
                      </FormField>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase text-slate-600">
                        Select Registered Teams in {activeSportObj?.name} ({sportTeams.length} available)
                      </p>
                      <Button size="sm" variant="outline" onClick={() => setSelectedTeamIds(sportTeams.map((t) => t.id))}>
                        Select All ({sportTeams.length})
                      </Button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {sportTeams.length === 0 ? (
                        <p className="text-xs text-slate-500">Register at least 2 teams in "Teams & Logos" tab first.</p>
                      ) : (
                        sportTeams.map((tm) => {
                          const checked = selectedTeamIds.includes(tm.id);
                          return (
                            <label
                              key={tm.id}
                              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                                checked ? 'border-sports bg-blue-50 text-sports-700' : 'border-slate-200 bg-white text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedTeamIds((prev) =>
                                    e.target.checked ? [...prev, tm.id] : prev.filter((x) => x !== tm.id)
                                  )
                                }
                              />
                              <TeamBadge name={tm.name} logoUrl={tm.logo_url} colorHex={tm.color_hex} size="sm" />
                              {tm.name}
                            </label>
                          );
                        })
                      )}
                    </div>
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        disabled={selectedTeamIds.length < 2 || generateBracket.isPending}
                        onClick={() => {
                          if (sportMatches.length > 0) setConfirmOverwriteBracket(true);
                          else generateBracket.mutate();
                        }}
                      >
                        <GitBranch className="h-4 w-4" />
                        Generate {activeSportObj?.name} Bracket
                      </Button>
                    </div>
                  </div>
                ) : null}

                {roundsGrouped.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">No bracket generated for this sport yet.</p>
                ) : (
                  <div className="flex gap-6 overflow-x-auto pb-4">
                    {roundsGrouped.map(([roundNum, list]) => (
                      <div key={roundNum} className="min-w-[270px] flex-1 space-y-3">
                        <div className="rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-white uppercase">
                          Round {roundNum} ({list.length})
                        </div>
                        {list.map((m) => (
                          <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm space-y-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-bold text-slate-500">{m.bracket_slot || `Match #${m.match_number}`}</span>
                              <Badge variant={statusVariant(m.status)}>{m.status}</Badge>
                            </div>
                            <div className="space-y-1.5 text-xs">
                              <div
                                className={`flex items-center justify-between rounded-md px-2.5 py-1.5 ${
                                  m.winner_team_id && m.winner_team_id === m.team_a?.id
                                    ? 'bg-emerald-50 font-bold text-emerald-900 border border-emerald-200'
                                    : 'bg-slate-50'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <TeamBadge name={m.team_a?.name || 'TBD'} logoUrl={m.team_a?.logo_url} colorHex={m.team_a?.color_hex} size="sm" />
                                  <span className="truncate">{m.team_a?.name || 'TBD'}</span>
                                </span>
                                <span className="font-bold">{m.result?.team_a_score ?? '—'}</span>
                              </div>
                              <div
                                className={`flex items-center justify-between rounded-md px-2.5 py-1.5 ${
                                  m.winner_team_id && m.winner_team_id === m.team_b?.id
                                    ? 'bg-emerald-50 font-bold text-emerald-900 border border-emerald-200'
                                    : 'bg-slate-50'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <TeamBadge name={m.team_b?.name || 'TBD'} logoUrl={m.team_b?.logo_url} colorHex={m.team_b?.color_hex} size="sm" />
                                  <span className="truncate">{m.team_b?.name || 'TBD'}</span>
                                </span>
                                <span className="font-bold">{m.result?.team_b_score ?? '—'}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 3: SCORES & STANDINGS (SCOREKEEPER + ADMIN/COORDINATOR + ATHLETE VIEWER) */}
          {innerTab === 'scores' ? (
            <div className="space-y-6">
              <Card>
                <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle>{activeSportObj ? `${activeSportObj.name} — Match Scores` : 'Match Scores'}</CardTitle>
                    <CardDescription>
                      {canScore
                        ? 'Fill or update scores for participating teams; live points & scores update standings immediately.'
                        : 'View match scores, team points, and standings.'}
                    </CardDescription>
                  </div>
                  {canScore && activeSportId && sportTeams.length >= 1 ? (
                    <div className="flex flex-wrap gap-2">
                      {sportTeams.length >= 2 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setQuickForm({
                              team_a_id: sportTeams[0]?.id || '',
                              team_b_id: sportTeams[1]?.id || '',
                              team_a_score: '0',
                              team_b_score: '0',
                              is_draw: false,
                              bracket_slot: 'Quick Match',
                              remarks: '',
                            });
                            setQuickMatchModal(true);
                          }}
                        >
                          <ClipboardCheck className="h-4 w-4" /> Quick Match Score
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          setEditingPoint(null);
                          setPointForm({
                            team_id: sportTeams[0]?.id || '',
                            points: '5',
                            category: 'Game Points',
                            notes: '',
                          });
                          setPointModal(true);
                        }}
                      >
                        <Plus className="h-4 w-4" /> Add Team Points
                      </Button>
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent className="divide-y divide-slate-100">
                  {sportMatches.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">No matches scheduled for scoring yet.</p>
                  ) : (
                    sportMatches.map((m) => (
                      <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <TeamBadge name={m.team_a?.name || 'TBD'} logoUrl={m.team_a?.logo_url} colorHex={m.team_a?.color_hex} size="sm" />
                          <span className="font-bold text-navy text-sm">{m.team_a?.name || 'TBD'}</span>
                          <span className="rounded-lg bg-navy text-white px-2.5 py-0.5 text-xs font-black">
                            {m.result ? `${m.result.team_a_score} – ${m.result.team_b_score}` : '0 – 0'}
                          </span>
                          <span className="font-bold text-navy text-sm">{m.team_b?.name || 'TBD'}</span>
                          <TeamBadge name={m.team_b?.name || 'TBD'} logoUrl={m.team_b?.logo_url} colorHex={m.team_b?.color_hex} size="sm" />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={statusVariant(m.result?.verification_status || m.verification_status)}>
                            {m.result?.verification_status || 'unverified'}
                          </Badge>
                          {canScore && m.team_a && m.team_b ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setScoringMatch(m);
                                setScoreForm({
                                  team_a_score: String(m.result?.team_a_score ?? 0),
                                  team_b_score: String(m.result?.team_b_score ?? 0),
                                  is_draw: Boolean(m.result?.is_draw),
                                  remarks: m.result?.remarks || '',
                                });
                              }}
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              Fill / Update Score
                            </Button>
                          ) : null}
                          {canManageEvents && m.result && m.result.verification_status !== 'verified' ? (
                            <>
                              <Button size="sm" variant="secondary" onClick={() => verifyScore.mutate({ matchId: m.id, decision: 'verified' })}>
                                <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                              </Button>
                              <Button size="sm" variant="danger" onClick={() => verifyScore.mutate({ matchId: m.id, decision: 'disputed' })}>
                                <ShieldAlert className="h-3.5 w-3.5" /> Dispute
                              </Button>
                            </>
                          ) : null}
                          {canManageEvents && m.result ? (
                            <Button size="icon" variant="ghost" aria-label="Clear score" onClick={() => setClearScoreTarget(m)}>
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>{activeSportObj ? `${activeSportObj.name} — Team Points Ledger` : 'Team Points Ledger'}</CardTitle>
                  <CardDescription>Direct points awarded or adjusted per team in this sport</CardDescription>
                </CardHeader>
                <CardContent className="divide-y divide-slate-100">
                  {teamPoints.length === 0 ? (
                    <p className="text-sm text-slate-500 py-5 text-center">No direct team points added for this sport yet.</p>
                  ) : (
                    teamPoints.map((tp) => (
                      <div key={tp.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <TeamBadge name={tp.teams?.name || 'Team'} shortCode={tp.teams?.short_code} colorHex={tp.teams?.color_hex} logoUrl={tp.teams?.logo_url} size="sm" />
                          <div>
                            <p className="font-bold text-sm text-navy">{tp.teams?.name || 'Team'}</p>
                            <p className="text-xs text-slate-500">{tp.category} {tp.notes ? `· ${tp.notes}` : ''}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={tp.points >= 0 ? 'success' : 'danger'}>
                            {tp.points >= 0 ? `+${tp.points}` : tp.points} pts
                          </Badge>
                          <Badge variant={statusVariant(tp.verification_status)}>{tp.verification_status}</Badge>
                          {canScore ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingPoint(tp);
                                setPointForm({
                                  team_id: tp.team_id,
                                  points: String(tp.points),
                                  category: tp.category,
                                  notes: tp.notes || '',
                                });
                                setPointModal(true);
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Update
                            </Button>
                          ) : null}
                          {canManageEvents ? (
                            <Button size="icon" variant="ghost" aria-label="Delete point entry" onClick={() => setDeletePointTarget(tp)}>
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <DataTable
                caption="Event sport standings"
                rows={standings}
                columns={[
                  { key: 'rank', header: '#', sortable: true, render: (r) => <span className="font-extrabold text-navy">#{r.rank}</span> },
                  {
                    key: 'team_name',
                    header: 'Team',
                    sortable: true,
                    render: (r) => (
                      <div className="flex items-center gap-2.5">
                        <TeamBadge name={r.team_name} shortCode={r.short_code} colorHex={r.color_hex} logoUrl={r.logo_url} size="sm" />
                        <span className="font-bold text-navy">{r.team_name}</span>
                      </div>
                    ),
                  },
                  { key: 'played', header: 'P', sortable: true, render: (r) => <span>{r.played}</span> },
                  { key: 'wins', header: 'W', sortable: true, render: (r) => <span className="font-bold text-emerald-700">{r.wins}</span> },
                  { key: 'draws', header: 'D', sortable: true, render: (r) => <span>{r.draws}</span> },
                  { key: 'losses', header: 'L', sortable: true, render: (r) => <span className="text-red-600">{r.losses}</span> },
                  { key: 'diff', header: 'Diff', sortable: true, render: (r) => <span>{r.diff >= 0 ? `+${r.diff}` : r.diff}</span> },
                  { key: 'awarded_points', header: 'Team Pts', sortable: true, render: (r) => <Badge variant="info">{r.awarded_points >= 0 ? `+${r.awarded_points}` : r.awarded_points}</Badge> },
                  { key: 'standings_points', header: 'Total Pts', sortable: true, render: (r) => <Badge variant="primary">{r.standings_points}</Badge> },
                ]}
                rowKey={(r) => r.team_id}
                emptyTitle="No standings points yet"
                emptyDescription="Standings populate immediately when match scores or team points are recorded."
              />
            </div>
          ) : null}

          {/* TAB 4: TEAMS & LOGOS INSIDE THIS EVENT + SPORT */}
          {innerTab === 'teams' && canViewTeamsTab ? (
            <div className="space-y-4">
              {canManageTeams && activeSportId ? (
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setEditingTeam(null);
                      setTeamForm({
                        sport_id: activeSportId,
                        name: '',
                        short_code: '',
                        division: 'Open',
                        color_hex: '#142B4A',
                        logo_url: '',
                        coach_id: '',
                        achievement_summary: '',
                        status: 'active',
                      });
                      setTeamModal(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Register Team in {activeSportObj?.name}
                  </Button>
                </div>
              ) : null}
              <DataTable
                caption="Registered event teams"
                rows={sportTeams}
                columns={teamColumns}
                rowKey={(t) => t.id}
                searchPlaceholder="Search teams inside this event..."
              />
            </div>
          ) : null}

          {/* TAB 5: SPORTS CATALOG INSIDE THIS CREATED EVENT */}
          {innerTab === 'catalog' && canManageEvents ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>Event Sports Catalog — {currentEvent?.name}</CardTitle>
                  <CardDescription>Manage sports included in this event cleanly; isolated from other events</CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {availableToAttach.length > 0 ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAttachSportId(availableToAttach[0]?.id || '');
                        setAttachSportModal(true);
                      }}
                    >
                      <Plus className="h-4 w-4" /> Add Existing Sport
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setEditingSport(null);
                      setSportForm({
                        name: '',
                        sport_code: '',
                        category: 'team_ball_net',
                        participant_type: 'team',
                        scoring_type: 'points',
                        min_players: '5',
                        max_players: '15',
                        divisionsText: "Men's, Women's, Open",
                        statsText: 'points:Points:pts, rebounds:Rebounds:reb, assists:Assists:ast',
                        description: '',
                      });
                      setNewSportModal(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Create New Sport
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="divide-y divide-slate-100">
                {eventSports.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">No sports added to this event yet.</p>
                ) : (
                  eventSports.map((sp) => (
                    <div key={sp.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-navy">
                          {sp.name} {sp.sport_code ? <span className="font-mono text-xs text-slate-400">({sp.sport_code})</span> : null}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sp.category.replaceAll('_', ' ')} · {sp.participant_type} · Scoring: {sp.scoring_type} · Roster: {sp.min_players}–{sp.max_players}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedSportId(sp.id);
                            setInnerTab('teams');
                          }}
                        >
                          Manage Teams &amp; Brackets
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${sp.name}`}
                          onClick={() => {
                            setEditingSport(sp);
                            setSportForm({
                              name: sp.name,
                              sport_code: sp.sport_code || '',
                              category: sp.category,
                              participant_type: sp.participant_type,
                              scoring_type: sp.scoring_type,
                              min_players: String(sp.min_players),
                              max_players: String(sp.max_players),
                              divisionsText: (sp.divisions || ['Open']).join(', '),
                              statsText: (sp.stat_schema || [])
                                .map((st) => `${st.key}:${st.label}:${st.unit || ''}`)
                                .join(', '),
                              description: sp.description || '',
                            });
                            setNewSportModal(true);
                          }}
                        >
                          <Pencil className="h-4 w-4 text-sports" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove or delete ${sp.name}`}
                          onClick={() => setDeleteSportTarget(sp)}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      {/* Register / Edit Team Modal WITH LOGO UPLOAD */}
      <ModalDialog
        open={teamModal}
        onOpenChange={setTeamModal}
        title={editingTeam ? 'Edit Registered Team & Logo' : `Register Team in ${currentEvent?.name || 'Event'}`}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveTeam.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="etm-sp" label="Event Sport" required>
              <Select id="etm-sp" required value={teamForm.sport_id} onChange={(e) => setTeamForm({ ...teamForm, sport_id: e.target.value })}>
                {eventSports.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="etm-name" label="Team Name" required>
              <Input id="etm-name" required value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="White Eagles Society" />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="etm-code" label="Short Code">
              <Input id="etm-code" maxLength={8} value={teamForm.short_code} onChange={(e) => setTeamForm({ ...teamForm, short_code: e.target.value.toUpperCase() })} />
            </FormField>
            <FormField id="etm-div" label="Division">
              <Select id="etm-div" value={teamForm.division} onChange={(e) => setTeamForm({ ...teamForm, division: e.target.value })}>
                {["Men's", "Women's", 'Mixed', 'Open', 'Juniors', 'Seniors'].map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="etm-clr" label="Team Color">
              <Input id="etm-clr" type="color" value={teamForm.color_hex} onChange={(e) => setTeamForm({ ...teamForm, color_hex: e.target.value })} className="h-10 p-1" />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <FormField id="etm-logo" label="Team Logo Image URL">
                <Input
                  id="etm-logo"
                  type="url"
                  value={teamForm.logo_url}
                  onChange={(e) => setTeamForm({ ...teamForm, logo_url: e.target.value })}
                  placeholder="https://... or upload logo on right"
                />
              </FormField>
            </div>
            <div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-navy hover:bg-slate-100 w-full justify-center">
                <Upload className="h-4 w-4 text-sports" />
                <span>{uploadingLogo ? 'Uploading...' : 'Upload Team Logo'}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={handleTeamLogoUpload} />
              </label>
            </div>
          </div>
          {teamForm.logo_url ? (
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <TeamBadge name={teamForm.name || 'Team'} logoUrl={teamForm.logo_url} size="lg" />
              <span className="font-semibold text-navy">Team Logo Preview Active</span>
            </div>
          ) : null}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="etm-ch" label="Head Coach">
              <Select id="etm-ch" value={teamForm.coach_id} onChange={(e) => setTeamForm({ ...teamForm, coach_id: e.target.value })}>
                <option value="">Unassigned</option>
                {coaches.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="etm-st" label="Status">
              <Select id="etm-st" value={teamForm.status} onChange={(e) => setTeamForm({ ...teamForm, status: e.target.value as Team['status'] })}>
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="withdrawn">Withdrawn</option>
              </Select>
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTeamModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveTeam.isPending}>{saveTeam.isPending ? 'Saving...' : 'Save Team'}</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Roster Modal */}
      <ModalDialog open={Boolean(rosterTeam)} onOpenChange={(v) => !v && setRosterTeam(null)} title={`Roster — ${rosterTeam?.name || ''}`}>
        <div className="space-y-4">
          {canManageTeams ? (
            <form onSubmit={(e) => { e.preventDefault(); if (memberForm.athlete_id) addRosterMember.mutate(); }} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
              <p className="text-xs font-bold uppercase text-slate-600 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-sports" /> Add Player to Roster
              </p>
              <div className="grid sm:grid-cols-3 gap-2">
                <Select required value={memberForm.athlete_id} onChange={(e) => setMemberForm({ ...memberForm, athlete_id: e.target.value })}>
                  <option value="">Choose athlete...</option>
                  {athletes.filter((a) => a.status === 'ACTIVE').map((a) => (
                    <option key={a.id} value={a.id}>{a.full_name}</option>
                  ))}
                </Select>
                <Input type="number" placeholder="Jersey #" value={memberForm.jersey_number} onChange={(e) => setMemberForm({ ...memberForm, jersey_number: e.target.value })} />
                <Input placeholder="Position" value={memberForm.position} onChange={(e) => setMemberForm({ ...memberForm, position: e.target.value })} />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={memberForm.is_captain} onChange={(e) => setMemberForm({ ...memberForm, is_captain: e.target.checked })} />
                  Team Captain
                </label>
                <Button type="submit" size="sm" variant="secondary" disabled={addRosterMember.isPending}>Add Athlete</Button>
              </div>
            </form>
          ) : null}
          {loadingRoster ? (
            <p className="text-sm text-slate-500 text-center py-4">Loading roster...</p>
          ) : roster.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-4">No players assigned to this team yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {roster.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-2 text-sm">
                  <div>
                    <p className="font-semibold text-navy">{m.athletes?.full_name || 'Player'}</p>
                    <p className="text-xs text-slate-500">{m.jersey_number ? `#${m.jersey_number}` : '—'} · {m.position || 'Player'}</p>
                  </div>
                  {canManageTeams ? (
                    <Button variant="ghost" size="sm" onClick={() => removeRosterMember.mutate(m.athlete_id)}>Remove</Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>

      {/* Attach Existing Sport to Event Modal */}
      <ModalDialog open={attachSportModal} onOpenChange={setAttachSportModal} title="Add Sport to Event" maxWidthClass="w-[92vw] max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); if (attachSportId) attachSport.mutate(attachSportId); }} className="space-y-4">
          <FormField id="att-sp" label="Select Sport from Catalog" required>
            <Select id="att-sp" required value={attachSportId} onChange={(e) => setAttachSportId(e.target.value)}>
              {availableToAttach.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.scoring_type})</option>
              ))}
            </Select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAttachSportModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={attachSport.isPending}>Add to Event</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Create or Edit Sport inside Event */}
      <ModalDialog
        open={newSportModal}
        onOpenChange={(v) => {
          setNewSportModal(v);
          if (!v) setEditingSport(null);
        }}
        title={editingSport ? `Edit Sport — ${editingSport.name}` : `Create Sport in ${currentEvent?.name || 'Event'}`}
      >
        <form onSubmit={(e) => { e.preventDefault(); createAndAttachSport.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="nsp-n" label="Sport Name" required>
              <Input id="nsp-n" required value={sportForm.name} onChange={(e) => setSportForm({ ...sportForm, name: e.target.value })} placeholder="Badminton Doubles" />
            </FormField>
            <FormField id="nsp-c" label="Code">
              <Input id="nsp-c" value={sportForm.sport_code} onChange={(e) => setSportForm({ ...sportForm, sport_code: e.target.value.toUpperCase() })} />
            </FormField>
            <FormField id="nsp-s" label="Scoring Type">
              <Select id="nsp-s" value={sportForm.scoring_type} onChange={(e) => setSportForm({ ...sportForm, scoring_type: e.target.value })}>
                <option value="points">Points</option>
                <option value="sets">Sets</option>
                <option value="rounds">Rounds</option>
                <option value="time_asc">Time (Lowest)</option>
                <option value="distance_desc">Distance (Highest)</option>
                <option value="match_points">Match Points</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="nsp-min" label="Min Players">
              <Input id="nsp-min" type="number" value={sportForm.min_players} onChange={(e) => setSportForm({ ...sportForm, min_players: e.target.value })} />
            </FormField>
            <FormField id="nsp-max" label="Max Players">
              <Input id="nsp-max" type="number" value={sportForm.max_players} onChange={(e) => setSportForm({ ...sportForm, max_players: e.target.value })} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNewSportModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={createAndAttachSport.isPending}>
              {editingSport ? 'Save Sport Changes' : 'Create & Add Sport'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Schedule or Edit Match Inside Event Modal */}
      <ModalDialog
        open={matchModal}
        onOpenChange={(v) => {
          setMatchModal(v);
          if (!v) setEditingMatch(null);
        }}
        title={editingMatch ? `Edit Match — ${activeSportObj?.name || 'Sport'}` : `Schedule ${activeSportObj?.name || 'Sport'} Match`}
      >
        <form onSubmit={(e) => { e.preventDefault(); scheduleSingleMatch.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="qm-ta" label="Team A">
              <Select id="qm-ta" value={matchForm.team_a_id} onChange={(e) => setMatchForm({ ...matchForm, team_a_id: e.target.value })}>
                <option value="">TBD</option>
                {sportTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
            <FormField id="qm-tb" label="Team B">
              <Select id="qm-tb" value={matchForm.team_b_id} onChange={(e) => setMatchForm({ ...matchForm, team_b_id: e.target.value })}>
                <option value="">TBD</option>
                {sportTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="qm-v" label="Venue">
              <Select id="qm-v" value={matchForm.venue_id} onChange={(e) => setMatchForm({ ...matchForm, venue_id: e.target.value })}>
                <option value="">Venue TBD</option>
                {(facData?.venues || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </FormField>
            <FormField id="qm-sl" label="Match Slot">
              <Input id="qm-sl" value={matchForm.bracket_slot} onChange={(e) => setMatchForm({ ...matchForm, bracket_slot: e.target.value })} placeholder="QF-1" />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="qm-s" label="Start Time" required>
              <Input id="qm-s" type="datetime-local" required value={matchForm.scheduled_start} onChange={(e) => setMatchForm({ ...matchForm, scheduled_start: e.target.value })} />
            </FormField>
            <FormField id="qm-e" label="End Time" required>
              <Input id="qm-e" type="datetime-local" required value={matchForm.scheduled_end} onChange={(e) => setMatchForm({ ...matchForm, scheduled_end: e.target.value })} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMatchModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={scheduleSingleMatch.isPending}>
              {editingMatch ? 'Save Match' : 'Schedule Match'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Fill / Update Match Score Modal */}
      <ModalDialog
        open={Boolean(scoringMatch)}
        onOpenChange={(v) => !v && setScoringMatch(null)}
        title="Fill / Update Match Score"
        description={`${scoringMatch?.team_a?.name || 'Team A'} vs ${scoringMatch?.team_b?.name || 'Team B'}`}
      >
        <form onSubmit={(e) => { e.preventDefault(); submitScore.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="esc-a" label={`${scoringMatch?.team_a?.name || 'Team A'} Score`} required>
              <Input id="esc-a" type="number" min={0} required value={scoreForm.team_a_score} onChange={(e) => setScoreForm({ ...scoreForm, team_a_score: e.target.value })} />
            </FormField>
            <FormField id="esc-b" label={`${scoringMatch?.team_b?.name || 'Team B'} Score`} required>
              <Input id="esc-b" type="number" min={0} required value={scoreForm.team_b_score} onChange={(e) => setScoreForm({ ...scoreForm, team_b_score: e.target.value })} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={scoreForm.is_draw} onChange={(e) => setScoreForm({ ...scoreForm, is_draw: e.target.checked })} />
            Draw / Tie
          </label>
          <FormField id="esc-rem" label="Remarks">
            <Textarea id="esc-rem" value={scoreForm.remarks} onChange={(e) => setScoreForm({ ...scoreForm, remarks: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setScoringMatch(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitScore.isPending}>Save Score</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Quick Match Score Modal inside Event */}
      <ModalDialog open={quickMatchModal} onOpenChange={setQuickMatchModal} title={`Record Quick Score — ${activeSportObj?.name || 'Sport'}`}>
        <form onSubmit={(e) => { e.preventDefault(); quickMatchMutation.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="eqm-ta" label="Team A" required>
              <Select id="eqm-ta" required value={quickForm.team_a_id} onChange={(e) => setQuickForm({ ...quickForm, team_a_id: e.target.value })}>
                {sportTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
            <FormField id="eqm-tb" label="Team B" required>
              <Select id="eqm-tb" required value={quickForm.team_b_id} onChange={(e) => setQuickForm({ ...quickForm, team_b_id: e.target.value })}>
                {sportTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="eqm-sa" label="Team A Score" required>
              <Input id="eqm-sa" type="number" min={0} required value={quickForm.team_a_score} onChange={(e) => setQuickForm({ ...quickForm, team_a_score: e.target.value })} />
            </FormField>
            <FormField id="eqm-sb" label="Team B Score" required>
              <Input id="eqm-sb" type="number" min={0} required value={quickForm.team_b_score} onChange={(e) => setQuickForm({ ...quickForm, team_b_score: e.target.value })} />
            </FormField>
            <FormField id="eqm-sl" label="Label">
              <Input id="eqm-sl" value={quickForm.bracket_slot} onChange={(e) => setQuickForm({ ...quickForm, bracket_slot: e.target.value })} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={quickForm.is_draw} onChange={(e) => setQuickForm({ ...quickForm, is_draw: e.target.checked })} />
            Draw / Tie
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setQuickMatchModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={quickMatchMutation.isPending}>Save Match Score</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Add / Update Team Points Modal inside Event */}
      <ModalDialog
        open={pointModal}
        onOpenChange={(v) => {
          setPointModal(v);
          if (!v) setEditingPoint(null);
        }}
        title={editingPoint ? 'Update Team Points' : `Add Points in ${activeSportObj?.name || 'Sport'}`}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveTeamPoints.mutate(); }} className="space-y-4">
          {!editingPoint ? (
            <FormField id="etp-tm" label="Team" required>
              <Select id="etp-tm" required value={pointForm.team_id} onChange={(e) => setPointForm({ ...pointForm, team_id: e.target.value })}>
                {sportTeams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          ) : null}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="etp-pts" label="Points" required>
              <Input id="etp-pts" type="number" required value={pointForm.points} onChange={(e) => setPointForm({ ...pointForm, points: e.target.value })} />
            </FormField>
            <FormField id="etp-cat" label="Category" required>
              <Select id="etp-cat" value={pointForm.category} onChange={(e) => setPointForm({ ...pointForm, category: e.target.value })}>
                <option value="Game Points">Game Points</option>
                <option value="Gold Medal / 1st Place">Gold Medal / 1st Place</option>
                <option value="Silver Medal / 2nd Place">Silver Medal / 2nd Place</option>
                <option value="Bronze Medal / 3rd Place">Bronze Medal / 3rd Place</option>
                <option value="Bonus Points">Bonus Points</option>
                <option value="Penalty / Deduction">Penalty / Deduction</option>
              </Select>
            </FormField>
          </div>
          <FormField id="etp-note" label="Notes">
            <Textarea id="etp-note" value={pointForm.notes} onChange={(e) => setPointForm({ ...pointForm, notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPointModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveTeamPoints.isPending}>
              {editingPoint ? 'Update Points' : 'Add Team Points'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteEventTarget)}
        onOpenChange={(v) => !v && setDeleteEventTarget(null)}
        title="Delete Event Permanently"
        message={`Permanently delete "${deleteEventTarget?.name}" and its event registrations?`}
        confirmLabel="Delete Event"
        loading={deleteEvent.isPending}
        onConfirm={() => {
          if (deleteEventTarget) deleteEvent.mutate(deleteEventTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteMatchTarget)}
        onOpenChange={(v) => !v && setDeleteMatchTarget(null)}
        title="Delete Match Permanently"
        message={`Delete match "${deleteMatchTarget?.team_a?.name || 'TBD'} vs ${deleteMatchTarget?.team_b?.name || 'TBD'}"?`}
        confirmLabel="Delete Match"
        loading={deleteMatch.isPending}
        onConfirm={() => {
          if (deleteMatchTarget) deleteMatch.mutate(deleteMatchTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(clearScoreTarget)}
        onOpenChange={(v) => !v && setClearScoreTarget(null)}
        title="Clear Match Score"
        message={`Clear recorded score for "${clearScoreTarget?.team_a?.name} vs ${clearScoreTarget?.team_b?.name}"?`}
        confirmLabel="Clear Score"
        loading={clearMatchScore.isPending}
        onConfirm={() => {
          if (clearScoreTarget) clearMatchScore.mutate(clearScoreTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletePointTarget)}
        onOpenChange={(v) => !v && setDeletePointTarget(null)}
        title="Delete Team Point Entry"
        message={`Delete "${deletePointTarget?.teams?.name}" (${deletePointTarget?.points} pts) entry?`}
        confirmLabel="Delete Points"
        loading={deleteTeamPoint.isPending}
        onConfirm={() => {
          if (deletePointTarget) deleteTeamPoint.mutate(deletePointTarget.id);
        }}
      />

      <ModalDialog
        open={Boolean(deleteSportTarget)}
        onOpenChange={(v) => !v && setDeleteSportTarget(null)}
        title={`Remove or Delete ${deleteSportTarget?.name || 'Sport'}`}
        maxWidthClass="w-[92vw] max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Choose whether to remove <strong>{deleteSportTarget?.name}</strong> only from this event or permanently
            delete it from the system catalog.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteSportTarget(null)}>Cancel</Button>
            <Button
              variant="secondary"
              disabled={detachSport.isPending}
              onClick={() => deleteSportTarget && detachSport.mutate(deleteSportTarget.id)}
            >
              Remove from Event Only
            </Button>
            <Button
              variant="danger"
              disabled={deleteSportPermanently.isPending}
              onClick={() => deleteSportTarget && deleteSportPermanently.mutate(deleteSportTarget.id)}
            >
              Delete Sport Permanently
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ConfirmDialog
        open={confirmOverwriteBracket}
        onOpenChange={setConfirmOverwriteBracket}
        title="Replace Existing Sport Bracket?"
        message={`Regenerating the bracket replaces existing scheduled matches for ${activeSportObj?.name || 'this sport'}.`}
        confirmLabel="Regenerate"
        loading={generateBracket.isPending}
        onConfirm={() => generateBracket.mutate()}
      />

      <ConfirmDialog
        open={Boolean(deleteTeamTarget)}
        onOpenChange={(v) => !v && setDeleteTeamTarget(null)}
        title="Delete Team Permanently"
        message={`Permanently delete team "${deleteTeamTarget?.name}" from this event?`}
        confirmLabel="Delete Team"
        loading={archiveTeam.isPending}
        onConfirm={() => {
          if (deleteTeamTarget) archiveTeam.mutate(deleteTeamTarget.id);
        }}
      />
    </div>
  );
}
