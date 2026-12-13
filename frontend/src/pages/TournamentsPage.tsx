import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, GitBranch, GraduationCap, Layers, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly, formatDateTime, toDatetimeLocalValue } from '@/lib/utils';
import type { Sport, Team } from '@/types';

interface AcademicYear {
  id: string;
  name: string;
  semester: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

interface SportsEvent {
  id: string;
  academic_year_id: string | null;
  academic_year_label?: string | null;
  name: string;
  theme: string | null;
  event_type: string;
  venue_summary: string | null;
  start_date: string;
  end_date: string;
  status: string;
  description: string | null;
}

interface Tournament {
  id: string;
  event_id: string | null;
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

interface ScheduleMatch {
  id: string;
  tournament_id: string;
  sport_id: string;
  round_number: number;
  match_number: number;
  bracket_slot: string | null;
  division: string;
  team_a?: { id: string; name: string; short_code?: string | null } | null;
  team_b?: { id: string; name: string; short_code?: string | null } | null;
  winner_team_id: string | null;
  scheduled_start: string;
  status: string;
  verification_status?: string;
  result?: { team_a_score: number; team_b_score: number; verification_status: string } | null;
}

export function TournamentsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator');

  const [tab, setTab] = useState<'events' | 'tournaments' | 'brackets'>('tournaments');
  const [ayModal, setAyModal] = useState(false);
  const [ayForm, setAyForm] = useState({
    name: '2026-2027',
    semester: '2nd Semester',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
    is_current: true,
  });

  const [eventModal, setEventModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<SportsEvent | null>(null);
  const [eventForm, setEventForm] = useState({
    academic_year_id: '',
    name: '',
    theme: '',
    event_type: 'Intramurals',
    venue_summary: '',
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    status: 'upcoming',
    description: '',
  });

  const [tournModal, setTournModal] = useState(false);
  const [editingTourn, setEditingTourn] = useState<Tournament | null>(null);
  const [tournForm, setTournForm] = useState({
    event_id: '',
    name: '',
    season: '2026-2027',
    category_name: 'Collegiate',
    format: 'SINGLE_ELIMINATION' as Tournament['format'],
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    status: 'active',
    included_sport_ids: [] as string[],
    description: '',
  });

  const [selectedTournId, setSelectedTournId] = useState('');
  const [bracketSportId, setBracketSportId] = useState('');
  const [bracketFormat, setBracketFormat] = useState<'SINGLE_ELIMINATION' | 'DOUBLE_ELIMINATION' | 'ROUND_ROBIN'>('SINGLE_ELIMINATION');
  const [bracketVenueId, setBracketVenueId] = useState('');
  const [bracketStart, setBracketStart] = useState(toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()));
  const [selectedTeamIds, setSelectedTeamIds] = useState<string[]>([]);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'event' | 'tournament'; id: string; name: string } | null>(null);

  const { data: academicYears = [] } = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => api.get<AcademicYear[]>('/api/academic-years'),
  });
  const { data: events = [], isLoading: loadingEvents } = useQuery({
    queryKey: ['events'],
    queryFn: () => api.get<SportsEvent[]>('/api/events'),
  });
  const { data: tournaments = [], isLoading: loadingTourns } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () => api.get<Tournament[]>('/api/tournaments'),
  });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: () => api.get<Sport[]>('/api/sports') });
  const { data: teams = [] } = useQuery({ queryKey: ['teams'], queryFn: () => api.get<Team[]>('/api/teams') });
  const { data: schedules = [] } = useQuery({
    queryKey: ['schedules'],
    queryFn: () => api.get<ScheduleMatch[]>('/api/schedules'),
  });
  const { data: facData } = useQuery({
    queryKey: ['facilities'],
    queryFn: () => api.get<{ venues: Array<{ id: string; name: string }> }>('/api/facilities'),
  });

  const activeTournId = selectedTournId || tournaments[0]?.id || '';
  const activeSportId = bracketSportId || sports[0]?.id || '';

  const eligibleTeams = useMemo(
    () => teams.filter((t) => t.tournament_id === activeTournId && t.sport_id === activeSportId),
    [teams, activeTournId, activeSportId]
  );

  const bracketMatches = useMemo(() => {
    return schedules
      .filter((m) => m.tournament_id === activeTournId && (!activeSportId || m.sport_id === activeSportId))
      .sort((a, b) => a.round_number - b.round_number || a.match_number - b.match_number);
  }, [schedules, activeTournId, activeSportId]);

  const roundsGrouped = useMemo(() => {
    const map = new Map<number, ScheduleMatch[]>();
    for (const m of bracketMatches) {
      const list = map.get(m.round_number) || [];
      list.push(m);
      map.set(m.round_number, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [bracketMatches]);

  const saveAcademicYear = useMutation({
    mutationFn: () => api.post('/api/academic-years', ayForm),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['academic-years'] });
      notify('Academic term created cleanly');
      setAyModal(false);
    },
    onError: (err) => notify('Academic Year error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const saveEvent = useMutation({
    mutationFn: () => {
      const payload = { ...eventForm, academic_year_id: eventForm.academic_year_id || null };
      if (editingEvent) return api.patch(`/api/events/${editingEvent.id}`, payload);
      return api.post('/api/events', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editingEvent ? 'Event updated' : 'Sports event created');
      setEventModal(false);
    },
    onError: (err) => notify('Event error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const saveTourn = useMutation({
    mutationFn: () => {
      const payload = { ...tournForm, event_id: tournForm.event_id || null };
      if (editingTourn) return api.patch(`/api/tournaments/${editingTourn.id}`, payload);
      return api.post('/api/tournaments', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editingTourn ? 'Tournament updated' : 'Tournament created');
      setTournModal(false);
    },
    onError: (err) => notify('Tournament error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const generateBracket = useMutation({
    mutationFn: () =>
      api.post(`/api/tournaments/${activeTournId}/brackets/generate`, {
        sport_id: activeSportId,
        format: bracketFormat,
        team_ids: selectedTeamIds,
        venue_id: bracketVenueId || null,
        start_time: new Date(bracketStart).toISOString(),
        clear_existing: true,
      }),
    onSuccess: (res: unknown) => {
      qc.invalidateQueries({ queryKey: ['schedules'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      const data = res as { created_count?: number };
      notify('Bracket generated cleanly', `${data?.created_count ?? 0} bracket matches saved.`);
      setConfirmOverwrite(false);
    },
    onError: (err) => notify('Bracket error', err instanceof Error ? err.message : 'Failed to generate', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!deleteTarget) return;
      if (deleteTarget.kind === 'event') return api.delete(`/api/events/${deleteTarget.id}`);
      return api.delete(`/api/tournaments/${deleteTarget.id}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] });
      qc.invalidateQueries({ queryKey: ['tournaments'] });
      notify('Record archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Archive failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const eventCols: ColumnDef<SportsEvent>[] = [
    {
      key: 'name',
      header: 'School Event',
      sortable: true,
      render: (e) => (
        <div>
          <p className="font-bold text-navy">{e.name}</p>
          <p className="text-xs text-slate-500">{e.theme || e.event_type}</p>
        </div>
      ),
    },
    {
      key: 'academic_year_label',
      header: 'Academic Year',
      render: (e) => <span className="text-xs font-medium">{e.academic_year_label || 'Current Term'}</span>,
    },
    {
      key: 'start_date',
      header: 'Schedule Window',
      sortable: true,
      render: (e) => (
        <span className="text-xs">
          {formatDateOnly(e.start_date)} — {formatDateOnly(e.end_date)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) => <Badge variant={statusVariant(e.status)}>{e.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (e) =>
        canEdit ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingEvent(e);
                setEventForm({
                  academic_year_id: e.academic_year_id || '',
                  name: e.name,
                  theme: e.theme || '',
                  event_type: e.event_type || 'Intramurals',
                  venue_summary: e.venue_summary || '',
                  start_date: e.start_date,
                  end_date: e.end_date,
                  status: e.status,
                  description: e.description || '',
                });
                setEventModal(true);
              }}
              aria-label={`Edit ${e.name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDeleteTarget({ kind: 'event', id: e.id, name: e.name })}
              aria-label={`Archive ${e.name}`}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const tournCols: ColumnDef<Tournament>[] = [
    {
      key: 'name',
      header: 'Tournament',
      sortable: true,
      render: (t) => (
        <div>
          <p className="font-bold text-navy">{t.name}</p>
          <p className="text-xs text-slate-500">
            {t.season} · {t.category_name}
          </p>
        </div>
      ),
    },
    {
      key: 'format',
      header: 'Format',
      sortable: true,
      render: (t) => <Badge variant="info">{t.format.replaceAll('_', ' ')}</Badge>,
    },
    {
      key: 'included_sports',
      header: 'Included Sports',
      render: (t) => (
        <div className="flex flex-wrap gap-1">
          {(t.included_sports || []).length > 0 ? (
            t.included_sports!.map((s) => (
              <Badge key={s.id} variant="outline">
                {s.name}
              </Badge>
            ))
          ) : (
            <span className="text-xs text-slate-400">Multi-sport</span>
          )}
        </div>
      ),
    },
    {
      key: 'start_date',
      header: 'Dates',
      render: (t) => (
        <span className="text-xs">
          {formatDateOnly(t.start_date)} – {formatDateOnly(t.end_date)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (t) => <Badge variant={statusVariant(t.status)}>{t.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (t) => (
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedTournId(t.id);
              setTab('brackets');
            }}
          >
            <GitBranch className="h-3.5 w-3.5" />
            Brackets
          </Button>
          {canEdit ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setEditingTourn(t);
                  setTournForm({
                    event_id: t.event_id || '',
                    name: t.name,
                    season: t.season,
                    category_name: t.category_name,
                    format: t.format,
                    start_date: t.start_date,
                    end_date: t.end_date,
                    status: t.status,
                    included_sport_ids: t.included_sport_ids || [],
                    description: t.description || '',
                  });
                  setTournModal(true);
                }}
                aria-label={`Edit ${t.name}`}
              >
                <Pencil className="h-4 w-4 text-sports" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDeleteTarget({ kind: 'tournament', id: t.id, name: t.name })}
                aria-label={`Archive ${t.name}`}
              >
                <Trash2 className="h-4 w-4 text-red-600" />
              </Button>
            </>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Events & Tournament Management"
        description="Manage academic terms, school sports events, multi-sport tournaments, Single/Double Elimination & Round Robin brackets"
        actions={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setAyModal(true)}>
                <GraduationCap className="h-4 w-4" />
                New Term
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setEditingEvent(null);
                  setEventModal(true);
                }}
              >
                <Calendar className="h-4 w-4" />
                New Event
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setEditingTourn(null);
                  setTournModal(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Create Tournament
              </Button>
            </div>
          ) : null
        }
      />

      <div role="tablist" aria-label="Competition views" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
        {[
          { key: 'tournaments', label: 'Tournaments', icon: Trophy },
          { key: 'events', label: 'School Sports Events', icon: Calendar },
          { key: 'brackets', label: 'Tournament Brackets', icon: Layers },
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
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors ${
                active ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'events' ? (
        <DataTable
          caption="School sports events"
          rows={events}
          columns={eventCols}
          rowKey={(e) => e.id}
          loading={loadingEvents}
          searchPlaceholder="Search events..."
        />
      ) : null}

      {tab === 'tournaments' ? (
        <DataTable
          caption="School tournaments"
          rows={tournaments}
          columns={tournCols}
          rowKey={(t) => t.id}
          loading={loadingTourns}
          searchPlaceholder="Search tournaments..."
        />
      ) : null}

      {tab === 'brackets' ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Bracket Generator &amp; Viewer</CardTitle>
              <CardDescription>
                Select tournament, sport, format, and participating teams to build Single Elimination, Double
                Elimination, or Round Robin fixtures.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid sm:grid-cols-4 gap-3">
                <FormField id="br-tourn" label="Tournament">
                  <Select
                    id="br-tourn"
                    value={activeTournId}
                    onChange={(e) => {
                      setSelectedTournId(e.target.value);
                      setSelectedTeamIds([]);
                    }}
                  >
                    {tournaments.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField id="br-sport" label="Sport">
                  <Select
                    id="br-sport"
                    value={activeSportId}
                    onChange={(e) => {
                      setBracketSportId(e.target.value);
                      setSelectedTeamIds([]);
                    }}
                  >
                    {sports.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </FormField>

                <FormField id="br-fmt" label="Bracket Format">
                  <Select
                    id="br-fmt"
                    value={bracketFormat}
                    onChange={(e) => setBracketFormat(e.target.value as typeof bracketFormat)}
                  >
                    <option value="SINGLE_ELIMINATION">Single Elimination</option>
                    <option value="DOUBLE_ELIMINATION">Double Elimination</option>
                    <option value="ROUND_ROBIN">Round Robin</option>
                  </Select>
                </FormField>

                <FormField id="br-venue" label="Default Venue">
                  <Select id="br-venue" value={bracketVenueId} onChange={(e) => setBracketVenueId(e.target.value)}>
                    <option value="">Optional Venue</option>
                    {(facData?.venues || []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </Select>
                </FormField>
              </div>

              {canEdit ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase text-slate-600">
                      Participating Teams in Selected Sport ({eligibleTeams.length} available)
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedTeamIds(eligibleTeams.map((t) => t.id))}
                      >
                        Select All ({eligibleTeams.length})
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setSelectedTeamIds([])}>
                        Clear
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {eligibleTeams.length === 0 ? (
                      <p className="text-xs text-slate-500">No teams registered under this tournament &amp; sport yet.</p>
                    ) : (
                      eligibleTeams.map((tm) => {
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
                            {tm.name}
                          </label>
                        );
                      })
                    )}
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
                    <div className="w-60">
                      <FormField id="br-start" label="Kickoff Date & Time">
                        <Input
                          id="br-start"
                          type="datetime-local"
                          value={bracketStart}
                          onChange={(e) => setBracketStart(e.target.value)}
                        />
                      </FormField>
                    </div>
                    <Button
                      variant="primary"
                      disabled={selectedTeamIds.length < 2 || generateBracket.isPending}
                      onClick={() => {
                        if (bracketMatches.length > 0) setConfirmOverwrite(true);
                        else generateBracket.mutate();
                      }}
                    >
                      <GitBranch className="h-4 w-4" />
                      {generateBracket.isPending ? 'Generating...' : 'Generate Bracket Tree'}
                    </Button>
                  </div>
                </div>
              ) : null}

              {roundsGrouped.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No bracket slots found for this tournament and sport.
                </p>
              ) : (
                <div className="flex gap-6 overflow-x-auto pb-4">
                  {roundsGrouped.map(([roundNum, list]) => (
                    <div key={roundNum} className="min-w-[260px] flex-1 space-y-3">
                      <div className="rounded-lg bg-navy px-3 py-1.5 text-xs font-bold text-white uppercase tracking-wide">
                        Round {roundNum} ({list.length} {list.length === 1 ? 'Match' : 'Matches'})
                      </div>
                      {list.map((m) => (
                        <div key={m.id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm space-y-2">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-slate-500">{m.bracket_slot || `Match #${m.match_number}`}</span>
                            <Badge variant={statusVariant(m.status)}>{m.status}</Badge>
                          </div>
                          <div className="space-y-1 text-xs">
                            <div
                              className={`flex justify-between rounded-md px-2.5 py-1.5 ${
                                m.winner_team_id && m.winner_team_id === m.team_a?.id
                                  ? 'bg-emerald-50 font-bold text-emerald-900 border border-emerald-200'
                                  : 'bg-slate-50'
                              }`}
                            >
                              <span>{m.team_a?.name || 'TBD'}</span>
                              <span>{m.result?.team_a_score ?? '—'}</span>
                            </div>
                            <div
                              className={`flex justify-between rounded-md px-2.5 py-1.5 ${
                                m.winner_team_id && m.winner_team_id === m.team_b?.id
                                  ? 'bg-emerald-50 font-bold text-emerald-900 border border-emerald-200'
                                  : 'bg-slate-50'
                              }`}
                            >
                              <span>{m.team_b?.name || 'TBD'}</span>
                              <span>{m.result?.team_b_score ?? '—'}</span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-400">{formatDateTime(m.scheduled_start)}</p>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ModalDialog open={ayModal} onOpenChange={setAyModal} title="Add Academic Year / Semester" maxWidthClass="w-[92vw] max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); saveAcademicYear.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ay-name" label="Academic Year" required>
              <Input id="ay-name" required value={ayForm.name} onChange={(e) => setAyForm({ ...ayForm, name: e.target.value })} placeholder="2026-2027" />
            </FormField>
            <FormField id="ay-sem" label="Semester" required>
              <Select id="ay-sem" value={ayForm.semester} onChange={(e) => setAyForm({ ...ayForm, semester: e.target.value })}>
                <option value="1st Semester">1st Semester</option>
                <option value="2nd Semester">2nd Semester</option>
                <option value="Summer Term">Summer Term</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ay-s" label="Start Date" required>
              <Input id="ay-s" type="date" required value={ayForm.start_date} onChange={(e) => setAyForm({ ...ayForm, start_date: e.target.value })} />
            </FormField>
            <FormField id="ay-e" label="End Date" required>
              <Input id="ay-e" type="date" required value={ayForm.end_date} onChange={(e) => setAyForm({ ...ayForm, end_date: e.target.value })} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={ayForm.is_current} onChange={(e) => setAyForm({ ...ayForm, is_current: e.target.checked })} />
            Set as Active Current Academic Term
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAyModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveAcademicYear.isPending}>Save Term</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={eventModal} onOpenChange={setEventModal} title={editingEvent ? 'Edit Event' : 'Create School Event'}>
        <form onSubmit={(e) => { e.preventDefault(); saveEvent.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ev-name" label="Event Title" required>
              <Input id="ev-name" required value={eventForm.name} onChange={(e) => setEventForm({ ...eventForm, name: e.target.value })} placeholder="e.g. Intramurals 2027" />
            </FormField>
            <FormField id="ev-ay" label="Academic Year">
              <Select id="ev-ay" value={eventForm.academic_year_id} onChange={(e) => setEventForm({ ...eventForm, academic_year_id: e.target.value })}>
                <option value="">Default Academic Year</option>
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name} ({ay.semester})
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="ev-type" label="Event Type">
              <Input id="ev-type" value={eventForm.event_type} onChange={(e) => setEventForm({ ...eventForm, event_type: e.target.value })} />
            </FormField>
            <FormField id="ev-s" label="Start Date" required>
              <Input id="ev-s" type="date" required value={eventForm.start_date} onChange={(e) => setEventForm({ ...eventForm, start_date: e.target.value })} />
            </FormField>
            <FormField id="ev-e" label="End Date" required>
              <Input id="ev-e" type="date" required value={eventForm.end_date} onChange={(e) => setEventForm({ ...eventForm, end_date: e.target.value })} />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ev-theme" label="Theme">
              <Input id="ev-theme" value={eventForm.theme} onChange={(e) => setEventForm({ ...eventForm, theme: e.target.value })} />
            </FormField>
            <FormField id="ev-st" label="Status">
              <Select id="ev-st" value={eventForm.status} onChange={(e) => setEventForm({ ...eventForm, status: e.target.value })}>
                <option value="upcoming">Upcoming</option>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </FormField>
          </div>
          <FormField id="ev-desc" label="Description">
            <Textarea id="ev-desc" value={eventForm.description} onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEventModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveEvent.isPending}>Save Event</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={tournModal} onOpenChange={setTournModal} title={editingTourn ? 'Edit Tournament' : 'Create Tournament'}>
        <form onSubmit={(e) => { e.preventDefault(); saveTourn.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tr-name" label="Tournament Name" required>
              <Input id="tr-name" required value={tournForm.name} onChange={(e) => setTournForm({ ...tournForm, name: e.target.value })} />
            </FormField>
            <FormField id="tr-ev" label="Parent Sports Event">
              <Select id="tr-ev" value={tournForm.event_id} onChange={(e) => setTournForm({ ...tournForm, event_id: e.target.value })}>
                <option value="">Standalone Tournament</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tr-season" label="Season" required>
              <Input id="tr-season" required value={tournForm.season} onChange={(e) => setTournForm({ ...tournForm, season: e.target.value })} />
            </FormField>
            <FormField id="tr-div" label="Division / Category">
              <Input id="tr-div" value={tournForm.category_name} onChange={(e) => setTournForm({ ...tournForm, category_name: e.target.value })} />
            </FormField>
            <FormField id="tr-fmt" label="Tournament Format">
              <Select id="tr-fmt" value={tournForm.format} onChange={(e) => setTournForm({ ...tournForm, format: e.target.value as Tournament['format'] })}>
                <option value="SINGLE_ELIMINATION">Single Elimination</option>
                <option value="DOUBLE_ELIMINATION">Double Elimination</option>
                <option value="ROUND_ROBIN">Round Robin</option>
                <option value="MIXED">Mixed</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tr-s" label="Start Date" required>
              <Input id="tr-s" type="date" required value={tournForm.start_date} onChange={(e) => setTournForm({ ...tournForm, start_date: e.target.value })} />
            </FormField>
            <FormField id="tr-e" label="End Date" required>
              <Input id="tr-e" type="date" required value={tournForm.end_date} onChange={(e) => setTournForm({ ...tournForm, end_date: e.target.value })} />
            </FormField>
            <FormField id="tr-st" label="Status">
              <Select id="tr-st" value={tournForm.status} onChange={(e) => setTournForm({ ...tournForm, status: e.target.value })}>
                <option value="upcoming">Upcoming</option>
                <option value="active">Active</option>
                <option value="completed">Completed</option>
              </Select>
            </FormField>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">Included Sports</p>
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto rounded-lg border border-slate-200 p-2.5">
              {sports.map((sp) => {
                const checked = tournForm.included_sport_ids.includes(sp.id);
                return (
                  <label key={sp.id} className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setTournForm((prev) => ({
                          ...prev,
                          included_sport_ids: e.target.checked
                            ? [...prev.included_sport_ids, sp.id]
                            : prev.included_sport_ids.filter((id) => id !== sp.id),
                        }))
                      }
                    />
                    {sp.name}
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTournModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveTourn.isPending}>Save Tournament</Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={confirmOverwrite}
        onOpenChange={setConfirmOverwrite}
        title="Replace Existing Bracket?"
        message={`This tournament already has ${bracketMatches.length} scheduled bracket slot(s) for this sport. Generating a new bracket replaces those fixtures.`}
        confirmLabel="Replace & Generate"
        loading={generateBracket.isPending}
        onConfirm={() => generateBracket.mutate()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={`Archive ${deleteTarget?.kind === 'event' ? 'Event' : 'Tournament'}`}
        message={`Archive "${deleteTarget?.name}"? Associated matches and history stay preserved safely.`}
        confirmLabel="Archive"
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}
