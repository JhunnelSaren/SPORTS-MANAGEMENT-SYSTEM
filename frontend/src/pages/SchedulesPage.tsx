import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar as CalIcon, Dumbbell, Pencil, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly, formatDateTime, toDatetimeLocalValue } from '@/lib/utils';
import type { Coach, Sport, Team } from '@/types';

interface Venue {
  id: string;
  name: string;
  location: string;
}

interface Official {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  license_number: string | null;
  certification_level: string;
}

interface ScheduleRow {
  id: string;
  tournament_id: string;
  sport_id: string;
  venue_id: string | null;
  division: string;
  bracket_slot: string | null;
  team_a_id: string | null;
  team_b_id: string | null;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  notes: string | null;
  team_a?: { id: string; name: string } | null;
  team_b?: { id: string; name: string } | null;
  sport?: { id: string; name: string } | null;
  venue?: { id: string; name: string } | null;
  officials?: Array<{ official_id: string; officials?: { id: string; full_name: string } | null }>;
}

interface TrainingSession {
  id: string;
  team_id: string;
  coach_id: string | null;
  venue_id: string | null;
  title: string;
  session_date: string;
  start_time: string;
  end_time: string;
  focus_area: string | null;
  status: string;
  team_name?: string;
  coach_name?: string | null;
  venue_name?: string | null;
}

export function SchedulesPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canScheduleGames = hasRole('super_admin', 'sports_coordinator');
  const canCreateTraining = hasRole('super_admin', 'sports_coordinator', 'coach');
  const canViewOfficials = hasRole('super_admin', 'sports_coordinator', 'referee');
  const isSuperAdmin = hasRole('super_admin');

  const [tab, setTab] = useState<'games' | 'calendar' | 'training' | 'officials'>('games');
  const [matchModal, setMatchModal] = useState(false);
  const [editingMatch, setEditingMatch] = useState<ScheduleRow | null>(null);
  const [trainingModal, setTrainingModal] = useState(false);
  const [editingTraining, setEditingTraining] = useState<TrainingSession | null>(null);
  const [officialModal, setOfficialModal] = useState(false);
  const [editingOfficial, setEditingOfficial] = useState<Official | null>(null);

  const [cancelMatchTarget, setCancelMatchTarget] = useState<ScheduleRow | null>(null);
  const [deleteMatchTarget, setDeleteMatchTarget] = useState<ScheduleRow | null>(null);
  const [archiveTrainingTarget, setArchiveTrainingTarget] = useState<TrainingSession | null>(null);
  const [archiveOfficialTarget, setArchiveOfficialTarget] = useState<Official | null>(null);

  const [matchForm, setMatchForm] = useState({
    tournament_id: '',
    sport_id: '',
    venue_id: '',
    division: 'Open',
    bracket_slot: '',
    team_a_id: '',
    team_b_id: '',
    official_ids: [] as string[],
    scheduled_start: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
    scheduled_end: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 3600000).toISOString()),
    status: 'scheduled',
    notes: '',
  });

  const [trainingForm, setTrainingForm] = useState({
    team_id: '',
    coach_id: '',
    venue_id: '',
    title: '',
    session_date: new Date().toISOString().slice(0, 10),
    start_time: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
    end_time: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 5400000).toISOString()),
    focus_area: '',
    notes: '',
  });

  const [officialForm, setOfficialForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    license_number: '',
    certification_level: 'Regional',
  });

  const { data: schedules = [], isLoading } = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.get<ScheduleRow[]>('/api/schedules'),
  });
  const { data: trainings = [], isLoading: loadingTrainings } = useQuery({
    queryKey: ['training-sessions'],
    queryFn: () => api.get<TrainingSession[]>('/api/training-sessions'),
  });
  const { data: tournaments = [] } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () => api.get<Array<{ id: string; name: string }>>('/api/tournaments'),
    enabled: canScheduleGames,
  });
  const { data: sports = [] } = useQuery({
    queryKey: ['sports'],
    queryFn: () => api.get<Sport[]>('/api/sports'),
    enabled: canScheduleGames,
  });
  const { data: teams = [] } = useQuery({
    queryKey: ['teams'],
    queryFn: () => api.get<Team[]>('/api/teams'),
    enabled: canScheduleGames || canCreateTraining,
  });
  const { data: coaches = [] } = useQuery({
    queryKey: ['coaches'],
    queryFn: () => api.get<Coach[]>('/api/coaches'),
    enabled: canScheduleGames || canCreateTraining,
  });
  const { data: officials = [], isLoading: loadingOfficials } = useQuery({
    queryKey: ['officials'],
    queryFn: () => api.get<Official[]>('/api/officials'),
    enabled: canViewOfficials,
  });
  const { data: facData } = useQuery({
    queryKey: ['facilities'],
    queryFn: () => api.get<{ venues: Venue[] }>('/api/facilities'),
    enabled: canScheduleGames || canCreateTraining,
  });
  const venues = facData?.venues || [];

  const calendarGrouped = useMemo(() => {
    const map = new Map<string, Array<{ id: string; time: string; title: string; subtitle: string; status: string }>>();
    for (const s of schedules) {
      const dateKey = String(s.scheduled_start).slice(0, 10);
      const list = map.get(dateKey) || [];
      list.push({
        id: s.id,
        time: formatDateTime(s.scheduled_start, 'h:mm a'),
        title: `${s.team_a?.name || 'TBD'} vs ${s.team_b?.name || 'TBD'}`,
        subtitle: `${s.sport?.name || 'Sport'} · ${s.venue?.name || 'Venue TBD'}`,
        status: s.status,
      });
      map.set(dateKey, list);
    }
    for (const tr of trainings) {
      const dateKey = String(tr.start_time).slice(0, 10);
      const list = map.get(dateKey) || [];
      list.push({
        id: tr.id,
        time: formatDateTime(tr.start_time, 'h:mm a'),
        title: `[Training] ${tr.title}`,
        subtitle: `${tr.team_name || 'Team'} · ${tr.venue_name || 'Venue TBD'}`,
        status: tr.status,
      });
      map.set(dateKey, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [schedules, trainings]);

  const saveMatch = useMutation({
    mutationFn: () => {
      const payload = {
        ...matchForm,
        venue_id: matchForm.venue_id || null,
        team_a_id: matchForm.team_a_id || null,
        team_b_id: matchForm.team_b_id || null,
        scheduled_start: new Date(matchForm.scheduled_start).toISOString(),
        scheduled_end: new Date(matchForm.scheduled_end).toISOString(),
      };
      if (editingMatch) return api.patch(`/api/schedules/${editingMatch.id}`, payload);
      return api.post('/api/schedules', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editingMatch ? 'Schedule updated' : 'Game scheduled');
      setMatchModal(false);
    },
    onError: (err) => notify('Schedule Conflict / Error', err instanceof Error ? err.message : 'Conflict detected', 'error'),
  });

  const cancelMatch = useMutation({
    mutationFn: (id: string) => api.patch(`/api/schedules/${id}`, { status: 'cancelled' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedules'] });
      notify('Match cancelled');
      setCancelMatchTarget(null);
    },
  });

  const deleteMatch = useMutation({
    mutationFn: (id: string) => api.delete(`/api/schedules/${id}?permanent=true`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['event-workspace'] });
      notify('Match permanently deleted');
      setDeleteMatchTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Unable to delete match', 'error'),
  });

  const saveTraining = useMutation({
    mutationFn: () => {
      const payload = {
        ...trainingForm,
        coach_id: trainingForm.coach_id || null,
        venue_id: trainingForm.venue_id || null,
        start_time: new Date(trainingForm.start_time).toISOString(),
        end_time: new Date(trainingForm.end_time).toISOString(),
      };
      if (editingTraining) return api.patch(`/api/training-sessions/${editingTraining.id}`, payload);
      return api.post('/api/training-sessions', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['training-sessions'] });
      notify(editingTraining ? 'Training session updated' : 'Training session created');
      setTrainingModal(false);
    },
    onError: (err) => notify('Training Conflict / Error', err instanceof Error ? err.message : 'Conflict', 'error'),
  });

  const deleteTraining = useMutation({
    mutationFn: (id: string) => api.delete(`/api/training-sessions/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['training-sessions'] });
      notify(isSuperAdmin ? 'Training session deleted' : 'Training session archived');
      setArchiveTrainingTarget(null);
    },
  });

  const saveOfficial = useMutation({
    mutationFn: () => {
      if (editingOfficial) return api.patch(`/api/officials/${editingOfficial.id}`, officialForm);
      return api.post('/api/officials', officialForm);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['officials'] });
      notify(editingOfficial ? 'Sports official updated' : 'Sports official registered');
      setOfficialModal(false);
      setEditingOfficial(null);
      setOfficialForm({ full_name: '', email: '', phone: '', license_number: '', certification_level: 'Regional' });
    },
    onError: (err) => notify('Official error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const archiveOfficial = useMutation({
    mutationFn: (id: string) => api.delete(`/api/officials/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['officials'] });
      notify('Official archived');
      setArchiveOfficialTarget(null);
    },
  });

  const matchCols: ColumnDef<ScheduleRow>[] = [
    {
      key: 'team_a',
      header: 'Matchup',
      render: (m) => (
        <div>
          <p className="font-bold text-navy">
            {m.team_a?.name || 'TBD'} <span className="text-slate-400 font-normal">vs</span> {m.team_b?.name || 'TBD'}
          </p>
          <p className="text-xs text-slate-500">
            {m.sport?.name || 'Sport'} · {m.division} {m.bracket_slot ? `· ${m.bracket_slot}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'scheduled_start',
      header: 'Date & Time',
      sortable: true,
      render: (m) => <span className="text-xs font-medium">{formatDateTime(m.scheduled_start)}</span>,
    },
    {
      key: 'venue',
      header: 'Venue',
      render: (m) => <span className="text-xs">{m.venue?.name || 'Unassigned'}</span>,
    },
    {
      key: 'officials',
      header: 'Officials',
      render: (m) =>
        m.officials && m.officials.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {m.officials.map((o, idx) => (
              <Badge key={idx} variant="outline">
                {o.officials?.full_name || 'Official'}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-400">None assigned</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (m) => <Badge variant={statusVariant(m.status)}>{m.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (m) =>
        canScheduleGames ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingMatch(m);
                setMatchForm({
                  tournament_id: m.tournament_id,
                  sport_id: m.sport_id,
                  venue_id: m.venue_id || '',
                  division: m.division || 'Open',
                  bracket_slot: m.bracket_slot || '',
                  team_a_id: m.team_a_id || '',
                  team_b_id: m.team_b_id || '',
                  official_ids: (m.officials || []).map((o) => o.official_id),
                  scheduled_start: toDatetimeLocalValue(m.scheduled_start),
                  scheduled_end: toDatetimeLocalValue(m.scheduled_end),
                  status: m.status,
                  notes: m.notes || '',
                });
                setMatchModal(true);
              }}
              aria-label="Edit schedule"
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            {m.status !== 'cancelled' ? (
              <Button variant="ghost" size="sm" onClick={() => setCancelMatchTarget(m)}>
                Cancel
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete match"
              onClick={() => setDeleteMatchTarget(m)}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const trainingCols: ColumnDef<TrainingSession>[] = [
    {
      key: 'title',
      header: 'Session',
      sortable: true,
      render: (tr) => (
        <div>
          <p className="font-bold text-navy">{tr.title}</p>
          <p className="text-xs text-slate-500">{tr.focus_area || 'Conditioning & Practice'}</p>
        </div>
      ),
    },
    {
      key: 'team_name',
      header: 'Team & Coach',
      render: (tr) => (
        <span className="text-xs">
          {tr.team_name} {tr.coach_name ? `· Coach ${tr.coach_name}` : ''}
        </span>
      ),
    },
    {
      key: 'start_time',
      header: 'Window',
      sortable: true,
      render: (tr) => <span className="text-xs">{formatDateTime(tr.start_time)}</span>,
    },
    {
      key: 'venue_name',
      header: 'Facility',
      render: (tr) => <span className="text-xs">{tr.venue_name || 'TBD'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (tr) =>
        canCreateTraining ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingTraining(tr);
                setTrainingForm({
                  team_id: tr.team_id,
                  coach_id: tr.coach_id || '',
                  venue_id: tr.venue_id || '',
                  title: tr.title,
                  session_date: tr.session_date,
                  start_time: toDatetimeLocalValue(tr.start_time),
                  end_time: toDatetimeLocalValue(tr.end_time),
                  focus_area: tr.focus_area || '',
                  notes: '',
                });
                setTrainingModal(true);
              }}
              aria-label={`Edit ${tr.title}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setArchiveTrainingTarget(tr)} aria-label="Archive session">
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const officialCols: ColumnDef<Official>[] = [
    {
      key: 'full_name',
      header: 'Official / Referee',
      sortable: true,
      render: (o) => (
        <div>
          <p className="font-bold text-navy">{o.full_name}</p>
          <p className="text-xs text-slate-500">{o.email || o.phone || 'No contact listed'}</p>
        </div>
      ),
    },
    { key: 'license_number', header: 'License #', render: (o) => <span className="font-mono text-xs">{o.license_number || '—'}</span> },
    { key: 'certification_level', header: 'Level', render: (o) => <Badge variant="info">{o.certification_level}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (o) =>
        canScheduleGames ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingOfficial(o);
                setOfficialForm({
                  full_name: o.full_name,
                  email: o.email || '',
                  phone: o.phone || '',
                  license_number: o.license_number || '',
                  certification_level: o.certification_level || 'Regional',
                });
                setOfficialModal(true);
              }}
              aria-label={`Edit ${o.full_name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setArchiveOfficialTarget(o)} aria-label={`Delete ${o.full_name}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Game & Training Scheduling"
        description="Conflict-checked schedules preventing overlapping venues, double-booked teams, and double-booked officials"
        actions={
          <div className="flex flex-wrap gap-2">
            {canScheduleGames ? (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingOfficial(null);
                  setOfficialForm({ full_name: '', email: '', phone: '', license_number: '', certification_level: 'Regional' });
                  setOfficialModal(true);
                }}
              >
                <ShieldCheck className="h-4 w-4" />
                Add Official
              </Button>
            ) : null}
            {canCreateTraining ? (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingTraining(null);
                  setTrainingForm((f) => ({
                    ...f,
                    team_id: teams[0]?.id || '',
                    coach_id: coaches[0]?.id || '',
                    venue_id: venues[0]?.id || '',
                    title: '',
                  }));
                  setTrainingModal(true);
                }}
              >
                <Dumbbell className="h-4 w-4" />
                Add Training
              </Button>
            ) : null}
            {canScheduleGames ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingMatch(null);
                  setMatchForm((f) => ({
                    ...f,
                    tournament_id: tournaments[0]?.id || '',
                    sport_id: sports[0]?.id || '',
                    venue_id: venues[0]?.id || '',
                  }));
                  setMatchModal(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Schedule Match
              </Button>
            ) : null}
          </div>
        }
      />

      <div role="tablist" className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 gap-1">
        {[
          { key: 'games', label: 'Match Schedules', icon: Users },
          { key: 'calendar', label: 'Calendar Agenda', icon: CalIcon },
          { key: 'training', label: 'Training Sessions', icon: Dumbbell },
          ...(canViewOfficials ? [{ key: 'officials', label: `Officials (${officials.length})`, icon: ShieldCheck }] : []),
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
                active ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'games' ? <DataTable caption="Scheduled games" rows={schedules} columns={matchCols} rowKey={(m) => m.id} loading={isLoading} /> : null}
      {tab === 'training' ? <DataTable caption="Training sessions" rows={trainings} columns={trainingCols} rowKey={(t) => t.id} loading={loadingTrainings} /> : null}
      {tab === 'officials' ? <DataTable caption="Sports officials" rows={officials} columns={officialCols} rowKey={(o) => o.id} loading={loadingOfficials} /> : null}

      {tab === 'calendar' ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {calendarGrouped.length === 0 ? (
            <p className="text-sm text-slate-500 col-span-full text-center py-8">No upcoming activities on calendar.</p>
          ) : (
            calendarGrouped.map(([dateKey, items]) => (
              <Card key={dateKey}>
                <CardHeader className="bg-navy text-white rounded-t-xl py-3">
                  <CardTitle className="text-white text-sm">{formatDateOnly(dateKey)}</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-slate-100 p-3">
                  {items.map((ev) => (
                    <div key={ev.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                      <div>
                        <p className="font-bold text-navy">{ev.title}</p>
                        <p className="text-slate-500">
                          {ev.time} · {ev.subtitle}
                        </p>
                      </div>
                      <Badge variant={statusVariant(ev.status)}>{ev.status}</Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      ) : null}

      <ModalDialog
        open={matchModal}
        onOpenChange={setMatchModal}
        title={editingMatch ? 'Reschedule / Edit Match' : 'Schedule Game Match'}
        description="Backend automatically verifies venue, team, maintenance, and official conflicts."
      >
        <form onSubmit={(e) => { e.preventDefault(); saveMatch.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ms-tourn" label="Tournament" required>
              <Select id="ms-tourn" required value={matchForm.tournament_id} onChange={(e) => setMatchForm({ ...matchForm, tournament_id: e.target.value })}>
                <option value="">Choose tournament...</option>
                {tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
            <FormField id="ms-sport" label="Sport" required>
              <Select id="ms-sport" required value={matchForm.sport_id} onChange={(e) => setMatchForm({ ...matchForm, sport_id: e.target.value })}>
                <option value="">Choose sport...</option>
                {sports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ms-ta" label="Team A">
              <Select id="ms-ta" value={matchForm.team_a_id} onChange={(e) => setMatchForm({ ...matchForm, team_a_id: e.target.value })}>
                <option value="">TBD</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
            <FormField id="ms-tb" label="Team B">
              <Select id="ms-tb" value={matchForm.team_b_id} onChange={(e) => setMatchForm({ ...matchForm, team_b_id: e.target.value })}>
                <option value="">TBD</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ms-venue" label="Venue">
              <Select id="ms-venue" value={matchForm.venue_id} onChange={(e) => setMatchForm({ ...matchForm, venue_id: e.target.value })}>
                <option value="">Select Venue</option>
                {venues.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.location})</option>)}
              </Select>
            </FormField>
            <FormField id="ms-slot" label="Bracket Slot / Label">
              <Input id="ms-slot" value={matchForm.bracket_slot} onChange={(e) => setMatchForm({ ...matchForm, bracket_slot: e.target.value })} placeholder="e.g. QF-1" />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ms-start" label="Start Time" required>
              <Input id="ms-start" type="datetime-local" required value={matchForm.scheduled_start} onChange={(e) => setMatchForm({ ...matchForm, scheduled_start: e.target.value })} />
            </FormField>
            <FormField id="ms-end" label="End Time" required>
              <Input id="ms-end" type="datetime-local" required value={matchForm.scheduled_end} onChange={(e) => setMatchForm({ ...matchForm, scheduled_end: e.target.value })} />
            </FormField>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">Assign Referees / Officials</p>
            <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 p-2.5">
              {officials.map((of) => (
                <label key={of.id} className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matchForm.official_ids.includes(of.id)}
                    onChange={(e) =>
                      setMatchForm((prev) => ({
                        ...prev,
                        official_ids: e.target.checked ? [...prev.official_ids, of.id] : prev.official_ids.filter((id) => id !== of.id),
                      }))
                    }
                  />
                  {of.full_name}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMatchModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveMatch.isPending}>
              {saveMatch.isPending ? 'Checking Conflicts...' : 'Save Schedule'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={trainingModal} onOpenChange={setTrainingModal} title={editingTraining ? 'Edit Training Session' : 'Schedule Team Training Session'}>
        <form onSubmit={(e) => { e.preventDefault(); saveTraining.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tr-title" label="Training Title" required>
              <Input id="tr-title" required value={trainingForm.title} onChange={(e) => setTrainingForm({ ...trainingForm, title: e.target.value })} placeholder="Defensive Drills & Conditioning" />
            </FormField>
            <FormField id="tr-tm" label="Team" required>
              <Select id="tr-tm" required value={trainingForm.team_id} onChange={(e) => setTrainingForm({ ...trainingForm, team_id: e.target.value })}>
                <option value="">Choose team...</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tr-coach" label="Coach">
              <Select id="tr-coach" value={trainingForm.coach_id} onChange={(e) => setTrainingForm({ ...trainingForm, coach_id: e.target.value })}>
                <option value="">Optional Coach</option>
                {coaches.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="tr-ven" label="Venue">
              <Select id="tr-ven" value={trainingForm.venue_id} onChange={(e) => setTrainingForm({ ...trainingForm, venue_id: e.target.value })}>
                <option value="">Optional Venue</option>
                {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </FormField>
            <FormField id="tr-date" label="Session Date" required>
              <Input id="tr-date" type="date" required value={trainingForm.session_date} onChange={(e) => setTrainingForm({ ...trainingForm, session_date: e.target.value })} />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tr-st" label="Start Time" required>
              <Input id="tr-st" type="datetime-local" required value={trainingForm.start_time} onChange={(e) => setTrainingForm({ ...trainingForm, start_time: e.target.value })} />
            </FormField>
            <FormField id="tr-et" label="End Time" required>
              <Input id="tr-et" type="datetime-local" required value={trainingForm.end_time} onChange={(e) => setTrainingForm({ ...trainingForm, end_time: e.target.value })} />
            </FormField>
          </div>
          <FormField id="tr-notes" label="Focus Area / Drills">
            <Textarea id="tr-notes" value={trainingForm.focus_area} onChange={(e) => setTrainingForm({ ...trainingForm, focus_area: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTrainingModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveTraining.isPending}>
              {editingTraining ? 'Save Changes' : 'Create Training'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={officialModal}
        onOpenChange={(v) => {
          setOfficialModal(v);
          if (!v) setEditingOfficial(null);
        }}
        title={editingOfficial ? 'Edit Sports Official / Referee' : 'Register Sports Official / Referee'}
        maxWidthClass="w-[92vw] max-w-md"
      >
        <form onSubmit={(e) => { e.preventDefault(); saveOfficial.mutate(); }} className="space-y-4">
          <FormField id="of-name" label="Official Full Name" required>
            <Input id="of-name" required value={officialForm.full_name} onChange={(e) => setOfficialForm({ ...officialForm, full_name: e.target.value })} />
          </FormField>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="of-lic" label="License Number">
              <Input id="of-lic" value={officialForm.license_number} onChange={(e) => setOfficialForm({ ...officialForm, license_number: e.target.value })} />
            </FormField>
            <FormField id="of-lvl" label="Certification Level">
              <Select id="of-lvl" value={officialForm.certification_level} onChange={(e) => setOfficialForm({ ...officialForm, certification_level: e.target.value })}>
                <option value="School">School</option>
                <option value="Regional">Regional</option>
                <option value="National">National</option>
                <option value="International">International</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="of-em" label="Email">
              <Input id="of-em" type="email" value={officialForm.email} onChange={(e) => setOfficialForm({ ...officialForm, email: e.target.value })} />
            </FormField>
            <FormField id="of-ph" label="Phone">
              <Input id="of-ph" type="tel" value={officialForm.phone} onChange={(e) => setOfficialForm({ ...officialForm, phone: e.target.value })} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOfficialModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveOfficial.isPending}>
              {editingOfficial ? 'Save Changes' : 'Register Official'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(cancelMatchTarget)}
        onOpenChange={(v) => !v && setCancelMatchTarget(null)}
        title="Cancel Scheduled Match"
        message={`Mark match (${cancelMatchTarget?.team_a?.name || 'TBD'} vs ${cancelMatchTarget?.team_b?.name || 'TBD'}) as cancelled?`}
        confirmLabel="Cancel Match"
        loading={cancelMatch.isPending}
        onConfirm={() => {
          if (cancelMatchTarget) cancelMatch.mutate(cancelMatchTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteMatchTarget)}
        onOpenChange={(v) => !v && setDeleteMatchTarget(null)}
        title="Delete Match Permanently"
        message={`Permanently delete match (${deleteMatchTarget?.team_a?.name || 'TBD'} vs ${deleteMatchTarget?.team_b?.name || 'TBD'}) and its score?`}
        confirmLabel="Delete Match"
        loading={deleteMatch.isPending}
        onConfirm={() => {
          if (deleteMatchTarget) deleteMatch.mutate(deleteMatchTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveTrainingTarget)}
        onOpenChange={(v) => !v && setArchiveTrainingTarget(null)}
        title="Archive Training Session"
        message={`Archive "${archiveTrainingTarget?.title}"?`}
        confirmLabel="Archive"
        loading={deleteTraining.isPending}
        onConfirm={() => {
          if (archiveTrainingTarget) deleteTraining.mutate(archiveTrainingTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(archiveOfficialTarget)}
        onOpenChange={(v) => !v && setArchiveOfficialTarget(null)}
        title="Archive Sports Official"
        message={`Archive official "${archiveOfficialTarget?.full_name}"?`}
        confirmLabel="Archive"
        loading={archiveOfficial.isPending}
        onConfirm={() => {
          if (archiveOfficialTarget) archiveOfficial.mutate(archiveOfficialTarget.id);
        }}
      />
    </div>
  );
}
