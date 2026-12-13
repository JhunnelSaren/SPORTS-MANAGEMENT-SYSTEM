import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import type { Athlete, Coach, Sport, Team } from '@/types';

interface TournamentItem {
  id: string;
  name: string;
  season: string;
}

interface TeamRow extends Omit<Team, 'coaches'> {
  roster_count?: number;
  coaches?: Array<{ team_id: string; role_type: string; coaches?: { id: string; full_name: string } | null }>;
}

interface RosterMember {
  id: string;
  team_id: string;
  athlete_id: string;
  jersey_number: number | null;
  position: string | null;
  is_captain: boolean;
  status: string;
  athletes?: Athlete | null;
}

const EMPTY_TEAM = {
  tournament_id: '',
  sport_id: '',
  name: '',
  short_code: '',
  division: 'Open',
  color_hex: '#142B4A',
  coach_id: '',
  achievement_summary: '',
  status: 'active' as Team['status'],
};

export function TeamsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator');

  const [sportFilter, setSportFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TeamRow | null>(null);
  const [form, setForm] = useState(EMPTY_TEAM);
  const [rosterTeam, setRosterTeam] = useState<TeamRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamRow | null>(null);
  const [memberForm, setMemberForm] = useState({ athlete_id: '', jersey_number: '', position: '', is_captain: false });

  const { data: teams = [], isLoading, error } = useQuery({
    queryKey: ['teams'],
    queryFn: () => api.get<TeamRow[]>('/api/teams'),
  });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: () => api.get<Sport[]>('/api/sports') });
  const { data: tournaments = [] } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () => api.get<TournamentItem[]>('/api/tournaments'),
  });
  const { data: coaches = [] } = useQuery({ queryKey: ['coaches'], queryFn: () => api.get<Coach[]>('/api/coaches') });
  const { data: athletes = [] } = useQuery({
    queryKey: ['athletes'],
    queryFn: () => api.get<Athlete[]>('/api/athletes'),
  });

  const { data: roster = [], isLoading: loadingRoster } = useQuery({
    queryKey: ['team-roster', rosterTeam?.id],
    queryFn: () => api.get<RosterMember[]>(`/api/teams/${rosterTeam?.id}/members`),
    enabled: Boolean(rosterTeam?.id),
  });

  const sportMap = useMemo(() => Object.fromEntries(sports.map((s) => [s.id, s.name])), [sports]);
  const tourneyMap = useMemo(() => Object.fromEntries(tournaments.map((t) => [t.id, t.name])), [tournaments]);

  const filtered = useMemo(
    () => (sportFilter ? teams.filter((t) => t.sport_id === sportFilter) : teams),
    [teams, sportFilter]
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        coach_id: form.coach_id || null,
        short_code: form.short_code || null,
        achievement_summary: form.achievement_summary || null,
      };
      if (editing) return api.patch(`/api/teams/${editing.id}`, payload);
      return api.post('/api/teams', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['teams'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editing ? 'Team updated' : 'Team created');
      setModalOpen(false);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Unable to save team', 'error'),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/teams/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['teams'] });
      notify('Team archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Archive failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const addMemberMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/teams/${rosterTeam?.id}/members`, {
        athlete_id: memberForm.athlete_id,
        jersey_number: memberForm.jersey_number ? Number(memberForm.jersey_number) : null,
        position: memberForm.position || null,
        is_captain: memberForm.is_captain,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-roster', rosterTeam?.id] });
      qc.invalidateQueries({ queryKey: ['teams'] });
      setMemberForm({ athlete_id: '', jersey_number: '', position: '', is_captain: false });
      notify('Athlete added to team roster');
    },
    onError: (err) => notify('Roster conflict', err instanceof Error ? err.message : 'Unable to add athlete', 'error'),
  });

  const removeMemberMutation = useMutation({
    mutationFn: (athleteId: string) => api.delete(`/api/teams/${rosterTeam?.id}/members/${athleteId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['team-roster', rosterTeam?.id] });
      qc.invalidateQueries({ queryKey: ['teams'] });
      notify('Athlete removed from roster');
    },
    onError: (err) => notify('Remove failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_TEAM,
      tournament_id: tournaments[0]?.id || '',
      sport_id: sports[0]?.id || '',
    });
    setModalOpen(true);
  };

  const openEdit = (t: TeamRow) => {
    setEditing(t);
    setForm({
      tournament_id: t.tournament_id,
      sport_id: t.sport_id,
      name: t.name,
      short_code: t.short_code || '',
      division: t.division || 'Open',
      color_hex: t.color_hex || '#142B4A',
      coach_id: t.coaches?.[0]?.coaches?.id || t.coach_id || '',
      achievement_summary: t.achievement_summary || '',
      status: t.status || 'active',
    });
    setModalOpen(true);
  };

  const columns: ColumnDef<TeamRow>[] = [
    {
      key: 'name',
      header: 'Team',
      sortable: true,
      render: (t) => (
        <div className="flex items-center gap-2.5">
          <span
            className="h-7 w-7 rounded-lg border border-slate-200 flex items-center justify-center text-[10px] font-black text-white shrink-0"
            style={{ backgroundColor: t.color_hex || '#142B4A' }}
          >
            {(t.short_code || t.name.slice(0, 3)).toUpperCase()}
          </span>
          <div>
            <p className="font-bold text-navy">{t.name}</p>
            <p className="text-xs text-slate-500">{tourneyMap[t.tournament_id] || 'Competition'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'sport_id',
      header: 'Sport & Division',
      sortable: true,
      sortValue: (t) => sportMap[t.sport_id] || '',
      render: (t) => (
        <div>
          <p className="font-medium text-slate-800">{sportMap[t.sport_id] || 'Sport'}</p>
          <p className="text-xs text-slate-500">{t.division}</p>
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
      header: 'Roster Size',
      sortable: true,
      render: (t) => (
        <Button variant="outline" size="sm" onClick={() => setRosterTeam(t)}>
          <Users className="h-3.5 w-3.5" />
          <span>{t.roster_count ?? 0} Players</span>
        </Button>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (t) => <Badge variant={statusVariant(t.status)}>{t.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) =>
        canEdit ? (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => openEdit(t)} aria-label={`Edit ${t.name}`}>
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(t)} aria-label={`Archive ${t.name}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setRosterTeam(t)}>
            View Roster
          </Button>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Team & Roster Management"
        description="Configure college teams, assign coaches, track achievements, and manage active athlete rosters"
        actions={
          canEdit ? (
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Create Team
            </Button>
          ) : null
        }
      />

      <DataTable
        caption="Registered sports teams"
        rows={filtered}
        columns={columns}
        rowKey={(t) => t.id}
        loading={isLoading}
        error={error instanceof Error ? error.message : null}
        searchPlaceholder="Search teams, codes, divisions..."
        filterSlot={
          <Select
            aria-label="Filter teams by sport"
            value={sportFilter}
            onChange={(e) => setSportFilter(e.target.value)}
            className="w-44"
          >
            <option value="">All Sports</option>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        }
      />

      <ModalDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Edit Sports Team' : 'Create Sports Team'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tm-tourn" label="Tournament" required>
              <Select
                id="tm-tourn"
                required
                value={form.tournament_id}
                onChange={(e) => setForm({ ...form, tournament_id: e.target.value })}
              >
                <option value="">Select Tournament</option>
                {tournaments.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} ({tr.season})
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="tm-sport" label="Sport Category" required>
              <Select
                id="tm-sport"
                required
                value={form.sport_id}
                onChange={(e) => setForm({ ...form, sport_id: e.target.value })}
              >
                <option value="">Select Sport</option>
                {sports.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tm-name" label="Team Name" required>
              <Input
                id="tm-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. White Eagles Society"
              />
            </FormField>
            <FormField id="tm-code" label="Short Code">
              <Input
                id="tm-code"
                maxLength={8}
                value={form.short_code}
                onChange={(e) => setForm({ ...form, short_code: e.target.value.toUpperCase() })}
                placeholder="WES"
              />
            </FormField>
            <FormField id="tm-div" label="Division" required>
              <Select
                id="tm-div"
                value={form.division}
                onChange={(e) => setForm({ ...form, division: e.target.value })}
              >
                {["Men's", "Women's", 'Mixed', 'Open', 'Juniors', 'Seniors'].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tm-coach" label="Head Coach">
              <Select
                id="tm-coach"
                value={form.coach_id}
                onChange={(e) => setForm({ ...form, coach_id: e.target.value })}
              >
                <option value="">Unassigned</option>
                {coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="tm-color" label="Jersey Color">
              <Input
                id="tm-color"
                type="color"
                value={form.color_hex}
                onChange={(e) => setForm({ ...form, color_hex: e.target.value })}
                className="h-10 p-1"
              />
            </FormField>
            <FormField id="tm-stat" label="Status">
              <Select
                id="tm-stat"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as Team['status'] })}
              >
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="disqualified">Disqualified</option>
                <option value="withdrawn">Withdrawn</option>
              </Select>
            </FormField>
          </div>

          <FormField id="tm-ach" label="Team Achievements">
            <Textarea
              id="tm-ach"
              value={form.achievement_summary}
              onChange={(e) => setForm({ ...form, achievement_summary: e.target.value })}
              placeholder="e.g. 2025 Intramurals Champion"
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save Team' : 'Create Team'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Roster Modal */}
      <ModalDialog
        open={Boolean(rosterTeam)}
        onOpenChange={(v) => !v && setRosterTeam(null)}
        title={`Team Roster — ${rosterTeam?.name || ''}`}
        description="Assign athletes, designate team captain, and enforce single-team eligibility rules."
      >
        <div className="space-y-4">
          {canEdit ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!memberForm.athlete_id) return;
                addMemberMutation.mutate();
              }}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
            >
              <p className="text-xs font-bold uppercase text-slate-600 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-sports" /> Add Athlete to Roster
              </p>
              <div className="grid sm:grid-cols-3 gap-2">
                <Select
                  aria-label="Select athlete"
                  required
                  value={memberForm.athlete_id}
                  onChange={(e) => setMemberForm({ ...memberForm, athlete_id: e.target.value })}
                >
                  <option value="">Choose Athlete...</option>
                  {athletes
                    .filter((a) => a.status === 'ACTIVE')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.full_name} ({a.student_id_number || 'No ID'})
                      </option>
                    ))}
                </Select>
                <Input
                  type="number"
                  placeholder="Jersey #"
                  value={memberForm.jersey_number}
                  onChange={(e) => setMemberForm({ ...memberForm, jersey_number: e.target.value })}
                />
                <Input
                  placeholder="Position (e.g. Guard)"
                  value={memberForm.position}
                  onChange={(e) => setMemberForm({ ...memberForm, position: e.target.value })}
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={memberForm.is_captain}
                    onChange={(e) => setMemberForm({ ...memberForm, is_captain: e.target.checked })}
                  />
                  Assign as Team Captain
                </label>
                <Button type="submit" size="sm" variant="secondary" disabled={addMemberMutation.isPending}>
                  {addMemberMutation.isPending ? 'Adding...' : 'Add to Roster'}
                </Button>
              </div>
            </form>
          ) : null}

          {loadingRoster ? (
            <p className="text-sm text-slate-500 py-4 text-center">Loading roster...</p>
          ) : roster.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">No players currently assigned to this team.</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {roster.map((m) => (
                <div key={m.id} className="flex items-center justify-between px-4 py-2.5 bg-white text-sm">
                  <div>
                    <p className="font-semibold text-navy">
                      {m.athletes?.full_name || 'Athlete'}{' '}
                      {m.is_captain ? <Badge variant="warning">Captain</Badge> : null}
                    </p>
                    <p className="text-xs text-slate-500">
                      {m.athletes?.student_id_number || '—'} ·{' '}
                      {m.jersey_number !== null && m.jersey_number !== undefined ? `#${m.jersey_number}` : 'No #'} ·{' '}
                      {m.position || 'Player'}
                    </p>
                  </div>
                  {canEdit ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeMemberMutation.mutate(m.athlete_id)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Archive Sports Team"
        message={`Archive team "${deleteTarget?.name}"? Existing match history remains intact.`}
        confirmLabel="Archive Team"
        loading={archiveMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) archiveMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
