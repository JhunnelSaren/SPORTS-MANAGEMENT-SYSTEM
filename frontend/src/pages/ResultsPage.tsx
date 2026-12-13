import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, CheckCircle2, ClipboardCheck, Pencil, Plus, ShieldAlert, Trash2, Trophy } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { TeamBadge } from '@/components/TeamLogo';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import type { Sport } from '@/types';

interface MatchItem {
  id: string;
  sport_id: string;
  tournament_id: string;
  bracket_slot: string | null;
  scheduled_start: string;
  status: string;
  verification_status?: string;
  team_a?: { id: string; name: string; short_code?: string | null; color_hex?: string | null; logo_url?: string | null } | null;
  team_b?: { id: string; name: string; short_code?: string | null; color_hex?: string | null; logo_url?: string | null } | null;
  sport?: { id: string; name: string } | null;
  result?: {
    id: string;
    team_a_score: number;
    team_b_score: number;
    winner_team_id: string | null;
    is_draw: boolean;
    verification_status: string;
    remarks: string | null;
  } | null;
}

interface TeamOption {
  id: string;
  name: string;
  tournament_id: string;
  sport_id: string;
  short_code?: string | null;
  logo_url?: string | null;
  color_hex?: string | null;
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
  created_at: string;
  teams?: { id: string; name: string; short_code?: string | null; logo_url?: string | null; color_hex?: string | null } | null;
  sports?: { id: string; name: string } | null;
  tournaments?: { id: string; name: string } | null;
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

export function ResultsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();

  const canSubmitScore = hasRole('super_admin', 'sports_coordinator', 'referee');
  const canAdminManage = hasRole('super_admin', 'sports_coordinator');

  const [tab, setTab] = useState<'matches' | 'points' | 'standings'>('matches');
  const [eventFilter, setEventFilter] = useState('');
  const [sportFilter, setSportFilter] = useState('');

  // Match score modal
  const [scoringMatch, setScoringMatch] = useState<MatchItem | null>(null);
  const [scoreForm, setScoreForm] = useState({ team_a_score: '0', team_b_score: '0', is_draw: false, remarks: '' });
  const [clearScoreTarget, setClearScoreTarget] = useState<MatchItem | null>(null);
  const [deleteMatchTarget, setDeleteMatchTarget] = useState<MatchItem | null>(null);

  // Quick Match Score modal (create + score match even without pre-generated bracket)
  const [quickMatchModal, setQuickMatchModal] = useState(false);
  const [quickForm, setQuickForm] = useState({
    tournament_id: '',
    sport_id: '',
    team_a_id: '',
    team_b_id: '',
    team_a_score: '0',
    team_b_score: '0',
    is_draw: false,
    bracket_slot: 'Quick Match',
    remarks: '',
  });

  // Add / Edit Team Points modal
  const [pointModal, setPointModal] = useState(false);
  const [editingPoint, setEditingPoint] = useState<TeamPointRow | null>(null);
  const [deletePointTarget, setDeletePointTarget] = useState<TeamPointRow | null>(null);
  const [pointForm, setPointForm] = useState({
    tournament_id: '',
    sport_id: '',
    team_id: '',
    points: '5',
    category: 'Game Points',
    notes: '',
  });

  const { data: tournaments = [] } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () =>
      api.get<Array<{ id: string; name: string; included_sport_ids?: string[]; included_sports?: Array<{ id: string; name: string }> }>>(
        '/api/tournaments'
      ),
  });
  const { data: matches = [], isLoading } = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.get<MatchItem[]>('/api/schedules'),
  });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: () => api.get<Sport[]>('/api/sports') });
  const { data: allTeams = [] } = useQuery({ queryKey: ['teams'], queryFn: () => api.get<TeamOption[]>('/api/teams') });
  const { data: teamPoints = [], isLoading: loadingPoints } = useQuery({
    queryKey: ['team-points', eventFilter, sportFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (eventFilter) qs.set('tournament_id', eventFilter);
      if (sportFilter) qs.set('sport_id', sportFilter);
      return api.get<TeamPointRow[]>(`/api/team-points${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
  });
  const { data: standings = [], isLoading: loadingStandings } = useQuery({
    queryKey: ['standings', eventFilter, sportFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (eventFilter) qs.set('tournament_id', eventFilter);
      if (sportFilter) qs.set('sport_id', sportFilter);
      return api.get<StandingRow[]>(`/api/standings${qs.toString() ? `?${qs.toString()}` : ''}`);
    },
  });

  const availableSports = useMemo(() => {
    if (!eventFilter) return sports;
    const selectedTournament = tournaments.find((t) => t.id === eventFilter);
    if (!selectedTournament) return sports;
    const ids = new Set<string>([
      ...(selectedTournament.included_sport_ids || []),
      ...(selectedTournament.included_sports || []).map((s) => s.id),
    ]);
    if (ids.size === 0) return sports;
    return sports.filter((s) => ids.has(s.id));
  }, [eventFilter, tournaments, sports]);

  const sportsForModal = (tournamentId: string) => {
    const tr = tournaments.find((t) => t.id === tournamentId);
    if (!tr) return sports;
    const ids = new Set<string>([
      ...(tr.included_sport_ids || []),
      ...(tr.included_sports || []).map((s) => s.id),
    ]);
    return ids.size > 0 ? sports.filter((s) => ids.has(s.id)) : sports;
  };

  const teamsForModal = (tournamentId: string, sportId: string) =>
    allTeams.filter(
      (t) => (!tournamentId || t.tournament_id === tournamentId) && (!sportId || t.sport_id === sportId)
    );

  const filteredMatches = useMemo(() => {
    return matches.filter((m) => {
      if (eventFilter && m.tournament_id !== eventFilter) return false;
      if (sportFilter && m.sport_id !== sportFilter) return false;
      return true;
    });
  }, [matches, eventFilter, sportFilter]);

  const invalidateAllScoring = () => {
    qc.invalidateQueries({ queryKey: ['schedules'] });
    qc.invalidateQueries({ queryKey: ['standings'] });
    qc.invalidateQueries({ queryKey: ['team-points'] });
    qc.invalidateQueries({ queryKey: ['event-workspace'] });
    qc.invalidateQueries({ queryKey: ['event-standings'] });
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
  };

  const submitMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/matches/${scoringMatch?.id}/result`, {
        team_a_score: Number(scoreForm.team_a_score),
        team_b_score: Number(scoreForm.team_b_score),
        is_draw: scoreForm.is_draw,
        remarks: scoreForm.remarks || null,
      }),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Match score updated cleanly', 'Standings recalculated with updated score.');
      setScoringMatch(null);
    },
    onError: (err) => notify('Score error', err instanceof Error ? err.message : 'Unable to submit score', 'error'),
  });

  const quickMatchMutation = useMutation({
    mutationFn: () =>
      api.post('/api/matches/quick-score', {
        ...quickForm,
        team_a_score: Number(quickForm.team_a_score),
        team_b_score: Number(quickForm.team_b_score),
        remarks: quickForm.remarks || null,
      }),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Match score recorded cleanly', 'Standings updated immediately.');
      setQuickMatchModal(false);
    },
    onError: (err) => notify('Quick score error', err instanceof Error ? err.message : 'Unable to record score', 'error'),
  });

  const verifyMutation = useMutation({
    mutationFn: ({ matchId, decision }: { matchId: string; decision: 'verified' | 'disputed' }) =>
      api.post(`/api/matches/${matchId}/verify`, { decision }),
    onSuccess: (_, vars) => {
      invalidateAllScoring();
      notify(vars.decision === 'verified' ? 'Match result verified!' : 'Match result marked disputed');
    },
    onError: (err) => notify('Verification failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const clearMatchResult = useMutation({
    mutationFn: (matchId: string) => api.delete(`/api/matches/${matchId}/result`),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Match score cleared');
      setClearScoreTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const deleteMatch = useMutation({
    mutationFn: (matchId: string) => api.delete(`/api/schedules/${matchId}?permanent=true`),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Match deleted');
      setDeleteMatchTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const savePointMutation = useMutation({
    mutationFn: () => {
      if (editingPoint) {
        return api.patch(`/api/team-points/${editingPoint.id}`, {
          points: Number(pointForm.points),
          category: pointForm.category,
          notes: pointForm.notes || null,
        });
      }
      return api.post('/api/team-points', {
        ...pointForm,
        points: Number(pointForm.points),
        notes: pointForm.notes || null,
      });
    },
    onSuccess: () => {
      invalidateAllScoring();
      notify(editingPoint ? 'Team points updated' : 'Team points awarded!', 'Team standings points updated immediately.');
      setPointModal(false);
    },
    onError: (err) => notify('Points error', err instanceof Error ? err.message : 'Unable to save points', 'error'),
  });

  const verifyPointMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'verified' | 'disputed' }) =>
      api.patch(`/api/team-points/${id}`, { verification_status: status }),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Team points verification updated');
    },
  });

  const deletePointMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/team-points/${id}`),
    onSuccess: () => {
      invalidateAllScoring();
      notify('Team point entry deleted');
      setDeletePointTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const openQuickMatchModal = () => {
    const evId = eventFilter || tournaments[0]?.id || '';
    const spList = sportsForModal(evId);
    const spId = sportFilter && spList.some((s) => s.id === sportFilter) ? sportFilter : spList[0]?.id || '';
    const tList = teamsForModal(evId, spId);
    setQuickForm({
      tournament_id: evId,
      sport_id: spId,
      team_a_id: tList[0]?.id || '',
      team_b_id: tList[1]?.id || '',
      team_a_score: '0',
      team_b_score: '0',
      is_draw: false,
      bracket_slot: 'Quick Match',
      remarks: '',
    });
    setQuickMatchModal(true);
  };

  const openAddPointModal = () => {
    const evId = eventFilter || tournaments[0]?.id || '';
    const spList = sportsForModal(evId);
    const spId = sportFilter && spList.some((s) => s.id === sportFilter) ? sportFilter : spList[0]?.id || '';
    const tList = teamsForModal(evId, spId);
    setEditingPoint(null);
    setPointForm({
      tournament_id: evId,
      sport_id: spId,
      team_id: tList[0]?.id || '',
      points: '5',
      category: 'Game Points',
      notes: '',
    });
    setPointModal(true);
  };

  const matchCols: ColumnDef<MatchItem>[] = [
    {
      key: 'team_a',
      header: 'Teams & Sport',
      render: (m) => (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 font-bold text-navy">
            <TeamBadge name={m.team_a?.name || 'TBD'} shortCode={m.team_a?.short_code} logoUrl={m.team_a?.logo_url} colorHex={m.team_a?.color_hex} size="sm" />
            <span>{m.team_a?.name || 'TBD'}</span>
            <span className="text-slate-400 font-normal">vs</span>
            <span>{m.team_b?.name || 'TBD'}</span>
            <TeamBadge name={m.team_b?.name || 'TBD'} shortCode={m.team_b?.short_code} logoUrl={m.team_b?.logo_url} colorHex={m.team_b?.color_hex} size="sm" />
          </div>
          <p className="text-xs text-slate-500">
            {m.sport?.name} {m.bracket_slot ? `· ${m.bracket_slot}` : ''} · {formatDateTime(m.scheduled_start)}
          </p>
        </div>
      ),
    },
    {
      key: 'score',
      header: 'Score',
      render: (m) =>
        m.result ? (
          <span className="text-base font-extrabold text-navy">
            {m.result.team_a_score} — {m.result.team_b_score}
          </span>
        ) : (
          <span className="text-xs text-slate-400">Not recorded</span>
        ),
    },
    {
      key: 'verification_status',
      header: 'Status',
      render: (m) => {
        const vst = m.result?.verification_status || m.verification_status || 'unverified';
        return <Badge variant={statusVariant(vst)}>{vst}</Badge>;
      },
    },
    {
      key: 'actions',
      header: 'Scoring Actions',
      render: (m) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {canSubmitScore && m.team_a && m.team_b ? (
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
          {canAdminManage && m.result && m.result.verification_status !== 'verified' ? (
            <>
              <Button size="sm" variant="secondary" onClick={() => verifyMutation.mutate({ matchId: m.id, decision: 'verified' })}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Verify
              </Button>
              <Button size="sm" variant="danger" onClick={() => verifyMutation.mutate({ matchId: m.id, decision: 'disputed' })}>
                <ShieldAlert className="h-3.5 w-3.5" /> Dispute
              </Button>
            </>
          ) : null}
          {canAdminManage && m.result ? (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Clear match score"
              title="Clear match score"
              onClick={() => setClearScoreTarget(m)}
            >
              <Trash2 className="h-4 w-4 text-amber-600" />
            </Button>
          ) : null}
          {canAdminManage ? (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Delete match"
              title="Delete match permanently"
              onClick={() => setDeleteMatchTarget(m)}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const pointsCols: ColumnDef<TeamPointRow>[] = [
    {
      key: 'teams',
      header: 'Team & Event',
      render: (p) => (
        <div className="flex items-center gap-2.5">
          <TeamBadge name={p.teams?.name || 'Team'} shortCode={p.teams?.short_code} colorHex={p.teams?.color_hex} logoUrl={p.teams?.logo_url} size="sm" />
          <div>
            <p className="font-bold text-navy">{p.teams?.name || 'Team'}</p>
            <p className="text-xs text-slate-500">
              {p.tournaments?.name || 'Event'} · {p.sports?.name || 'Sport'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category & Notes',
      render: (p) => (
        <div>
          <p className="font-semibold text-xs text-navy">{p.category}</p>
          <p className="text-xs text-slate-500">{p.notes || '—'}</p>
        </div>
      ),
    },
    {
      key: 'points',
      header: 'Points',
      sortable: true,
      render: (p) => (
        <Badge variant={p.points >= 0 ? 'success' : 'danger'}>
          {p.points >= 0 ? `+${p.points}` : p.points} pts
        </Badge>
      ),
    },
    {
      key: 'verification_status',
      header: 'Status',
      render: (p) => <Badge variant={statusVariant(p.verification_status)}>{p.verification_status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (p) => (
        <div className="flex flex-wrap items-center gap-1">
          {canSubmitScore ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingPoint(p);
                setPointForm({
                  tournament_id: p.tournament_id,
                  sport_id: p.sport_id,
                  team_id: p.team_id,
                  points: String(p.points),
                  category: p.category,
                  notes: p.notes || '',
                });
                setPointModal(true);
              }}
            >
              <Pencil className="h-3.5 w-3.5" /> Update
            </Button>
          ) : null}
          {canAdminManage && p.verification_status !== 'verified' ? (
            <Button size="sm" variant="secondary" onClick={() => verifyPointMutation.mutate({ id: p.id, status: 'verified' })}>
              <CheckCircle2 className="h-3.5 w-3.5" /> Verify
            </Button>
          ) : null}
          {canAdminManage ? (
            <Button size="icon" variant="ghost" aria-label="Delete team points" onClick={() => setDeletePointTarget(p)}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const standingCols: ColumnDef<StandingRow>[] = [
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
    { key: 'points_for', header: 'PF / PA', render: (r) => <span>{r.points_for} / {r.points_against}</span> },
    { key: 'diff', header: 'Diff', sortable: true, render: (r) => <span>{r.diff >= 0 ? `+${r.diff}` : r.diff}</span> },
    { key: 'awarded_points', header: 'Team Pts', sortable: true, render: (r) => <Badge variant="info">{r.awarded_points >= 0 ? `+${r.awarded_points}` : r.awarded_points}</Badge> },
    { key: 'standings_points', header: 'Total Pts', sortable: true, render: (r) => <Badge variant="primary">{r.standings_points}</Badge> },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Match Scoring & Team Points"
        description="Update match scores and add points for specific teams or sports with live standings sync"
        actions={
          canSubmitScore ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={openQuickMatchModal}>
                <ClipboardCheck className="h-4 w-4" /> Quick Match Score
              </Button>
              <Button variant="primary" onClick={openAddPointModal}>
                <Plus className="h-4 w-4" /> Add Team Points
              </Button>
            </div>
          ) : null
        }
      />

      <Card>
        <CardContent className="p-4 grid sm:grid-cols-2 gap-3">
          <FormField id="res-ev" label="Filter by Event">
            <Select
              id="res-ev"
              value={eventFilter}
              onChange={(e) => {
                setEventFilter(e.target.value);
                setSportFilter('');
              }}
            >
              <option value="">All Events</option>
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="res-sp" label="Filter by Sport">
            <Select id="res-sp" value={sportFilter} onChange={(e) => setSportFilter(e.target.value)}>
              <option value="">All Sports</option>
              {availableSports.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </FormField>
        </CardContent>
      </Card>

      <div role="tablist" className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'matches'}
          onClick={() => setTab('matches')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'matches' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          Match Scores ({filteredMatches.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'points'}
          onClick={() => setTab('points')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'points' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Award className="h-4 w-4" />
          Team &amp; Sport Points ({teamPoints.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'standings'}
          onClick={() => setTab('standings')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'standings' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Trophy className="h-4 w-4" />
          Standings &amp; Points
        </button>
      </div>

      {tab === 'matches' ? (
        <DataTable
          caption="Match scoring table"
          rows={filteredMatches}
          columns={matchCols}
          rowKey={(m) => m.id}
          loading={isLoading}
          emptyTitle="No scheduled matches yet"
          emptyDescription="Use Quick Match Score above or generate a tournament bracket inside Events to start scoring."
        />
      ) : tab === 'points' ? (
        <DataTable
          caption="Direct team and sport points ledger"
          rows={teamPoints}
          columns={pointsCols}
          rowKey={(p) => p.id}
          loading={loadingPoints}
          emptyTitle="No team points awarded yet"
          emptyDescription="Click Add Team Points to award or adjust points for a specific team and sport."
        />
      ) : (
        <DataTable
          caption="Team standings and awarded points"
          rows={standings}
          columns={standingCols}
          rowKey={(r) => r.team_id}
          loading={loadingStandings}
        />
      )}

      {/* Update Match Score Modal */}
      <ModalDialog
        open={Boolean(scoringMatch)}
        onOpenChange={(v) => !v && setScoringMatch(null)}
        title="Fill / Update Match Score"
        description={`${scoringMatch?.team_a?.name || 'Team A'} vs ${scoringMatch?.team_b?.name || 'Team B'}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="sc-a" label={`${scoringMatch?.team_a?.name || 'Team A'} Score`} required>
              <Input id="sc-a" type="number" min={0} required value={scoreForm.team_a_score} onChange={(e) => setScoreForm({ ...scoreForm, team_a_score: e.target.value })} />
            </FormField>
            <FormField id="sc-b" label={`${scoringMatch?.team_b?.name || 'Team B'} Score`} required>
              <Input id="sc-b" type="number" min={0} required value={scoreForm.team_b_score} onChange={(e) => setScoreForm({ ...scoreForm, team_b_score: e.target.value })} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={scoreForm.is_draw} onChange={(e) => setScoreForm({ ...scoreForm, is_draw: e.target.checked })} />
            Match ended in a Draw / Tie
          </label>
          <FormField id="sc-rem" label="Official Remarks">
            <Textarea id="sc-rem" value={scoreForm.remarks} onChange={(e) => setScoreForm({ ...scoreForm, remarks: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setScoringMatch(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitMutation.isPending}>
              {submitMutation.isPending ? 'Saving...' : 'Save Score'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Quick Match Score Modal */}
      <ModalDialog
        open={quickMatchModal}
        onOpenChange={setQuickMatchModal}
        title="Record Quick Match Score"
        description="Select Event, Sport, and participating Teams to record match score directly"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            quickMatchMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="qm-ev" label="Event" required>
              <Select
                id="qm-ev"
                required
                value={quickForm.tournament_id}
                onChange={(e) => {
                  const evId = e.target.value;
                  const spList = sportsForModal(evId);
                  const spId = spList[0]?.id || '';
                  const tList = teamsForModal(evId, spId);
                  setQuickForm({
                    ...quickForm,
                    tournament_id: evId,
                    sport_id: spId,
                    team_a_id: tList[0]?.id || '',
                    team_b_id: tList[1]?.id || '',
                  });
                }}
              >
                {tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
            <FormField id="qm-sp" label="Sport" required>
              <Select
                id="qm-sp"
                required
                value={quickForm.sport_id}
                onChange={(e) => {
                  const spId = e.target.value;
                  const tList = teamsForModal(quickForm.tournament_id, spId);
                  setQuickForm({
                    ...quickForm,
                    sport_id: spId,
                    team_a_id: tList[0]?.id || '',
                    team_b_id: tList[1]?.id || '',
                  });
                }}
              >
                {sportsForModal(quickForm.tournament_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="qm-ta" label="Team A" required>
              <Select id="qm-ta" required value={quickForm.team_a_id} onChange={(e) => setQuickForm({ ...quickForm, team_a_id: e.target.value })}>
                <option value="">Choose team...</option>
                {teamsForModal(quickForm.tournament_id, quickForm.sport_id).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="qm-tb" label="Team B" required>
              <Select id="qm-tb" required value={quickForm.team_b_id} onChange={(e) => setQuickForm({ ...quickForm, team_b_id: e.target.value })}>
                <option value="">Choose team...</option>
                {teamsForModal(quickForm.tournament_id, quickForm.sport_id).map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="qm-sa" label="Team A Score" required>
              <Input id="qm-sa" type="number" min={0} required value={quickForm.team_a_score} onChange={(e) => setQuickForm({ ...quickForm, team_a_score: e.target.value })} />
            </FormField>
            <FormField id="qm-sb" label="Team B Score" required>
              <Input id="qm-sb" type="number" min={0} required value={quickForm.team_b_score} onChange={(e) => setQuickForm({ ...quickForm, team_b_score: e.target.value })} />
            </FormField>
            <FormField id="qm-slot" label="Match Label">
              <Input id="qm-slot" value={quickForm.bracket_slot} onChange={(e) => setQuickForm({ ...quickForm, bracket_slot: e.target.value })} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={quickForm.is_draw} onChange={(e) => setQuickForm({ ...quickForm, is_draw: e.target.checked })} />
            Draw / Tie
          </label>
          <FormField id="qm-rem" label="Notes">
            <Textarea id="qm-rem" value={quickForm.remarks} onChange={(e) => setQuickForm({ ...quickForm, remarks: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setQuickMatchModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={quickMatchMutation.isPending || !quickForm.team_a_id || !quickForm.team_b_id}>
              {quickMatchMutation.isPending ? 'Saving...' : 'Save Match Score'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Add / Edit Team Points Modal */}
      <ModalDialog
        open={pointModal}
        onOpenChange={setPointModal}
        title={editingPoint ? 'Update Team Points Entry' : 'Add Points to Team / Sport'}
        description="Award or adjust tabulation/ranking points for a specific team & sport"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            savePointMutation.mutate();
          }}
          className="space-y-4"
        >
          {!editingPoint ? (
            <div className="grid sm:grid-cols-3 gap-3">
              <FormField id="tp-ev" label="Event" required>
                <Select
                  id="tp-ev"
                  required
                  value={pointForm.tournament_id}
                  onChange={(e) => {
                    const evId = e.target.value;
                    const spList = sportsForModal(evId);
                    const spId = spList[0]?.id || '';
                    const tList = teamsForModal(evId, spId);
                    setPointForm({ ...pointForm, tournament_id: evId, sport_id: spId, team_id: tList[0]?.id || '' });
                  }}
                >
                  {tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select>
              </FormField>
              <FormField id="tp-sp" label="Sport" required>
                <Select
                  id="tp-sp"
                  required
                  value={pointForm.sport_id}
                  onChange={(e) => {
                    const spId = e.target.value;
                    const tList = teamsForModal(pointForm.tournament_id, spId);
                    setPointForm({ ...pointForm, sport_id: spId, team_id: tList[0]?.id || '' });
                  }}
                >
                  {sportsForModal(pointForm.tournament_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </FormField>
              <FormField id="tp-tm" label="Team" required>
                <Select id="tp-tm" required value={pointForm.team_id} onChange={(e) => setPointForm({ ...pointForm, team_id: e.target.value })}>
                  <option value="">Choose team...</option>
                  {teamsForModal(pointForm.tournament_id, pointForm.sport_id).map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </Select>
              </FormField>
            </div>
          ) : null}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tp-pts" label="Points (positive or negative)" required>
              <Input id="tp-pts" type="number" required value={pointForm.points} onChange={(e) => setPointForm({ ...pointForm, points: e.target.value })} />
            </FormField>
            <FormField id="tp-cat" label="Point Category" required>
              <Select id="tp-cat" value={pointForm.category} onChange={(e) => setPointForm({ ...pointForm, category: e.target.value })}>
                <option value="Game Points">Game Points</option>
                <option value="Gold Medal / 1st Place">Gold Medal / 1st Place</option>
                <option value="Silver Medal / 2nd Place">Silver Medal / 2nd Place</option>
                <option value="Bronze Medal / 3rd Place">Bronze Medal / 3rd Place</option>
                <option value="Bonus Points">Bonus Points</option>
                <option value="Penalty / Deduction">Penalty / Deduction</option>
              </Select>
            </FormField>
          </div>
          <FormField id="tp-note" label="Reason / Notes">
            <Textarea id="tp-note" value={pointForm.notes} onChange={(e) => setPointForm({ ...pointForm, notes: e.target.value })} placeholder="e.g. Championship match win points" />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPointModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={savePointMutation.isPending || !pointForm.team_id}>
              {savePointMutation.isPending ? 'Saving...' : editingPoint ? 'Update Points' : 'Add Team Points'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(clearScoreTarget)}
        onOpenChange={(v) => !v && setClearScoreTarget(null)}
        title="Clear Match Score"
        message={`Clear recorded score for "${clearScoreTarget?.team_a?.name} vs ${clearScoreTarget?.team_b?.name}"?`}
        confirmLabel="Clear Score"
        loading={clearMatchResult.isPending}
        onConfirm={() => {
          if (clearScoreTarget) clearMatchResult.mutate(clearScoreTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteMatchTarget)}
        onOpenChange={(v) => !v && setDeleteMatchTarget(null)}
        title="Delete Match Permanently"
        message={`Delete match "${deleteMatchTarget?.team_a?.name} vs ${deleteMatchTarget?.team_b?.name}" and its scores?`}
        confirmLabel="Delete Match"
        loading={deleteMatch.isPending}
        onConfirm={() => {
          if (deleteMatchTarget) deleteMatch.mutate(deleteMatchTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deletePointTarget)}
        onOpenChange={(v) => !v && setDeletePointTarget(null)}
        title="Delete Team Points Entry"
        message={`Delete "${deletePointTarget?.teams?.name}" (${deletePointTarget?.points} pts) entry?`}
        confirmLabel="Delete Points"
        loading={deletePointMutation.isPending}
        onConfirm={() => {
          if (deletePointTarget) deletePointMutation.mutate(deletePointTarget.id);
        }}
      />
    </div>
  );
}
