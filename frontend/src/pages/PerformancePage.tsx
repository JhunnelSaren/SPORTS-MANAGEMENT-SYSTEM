import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Award, Pencil, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly } from '@/lib/utils';
import type { Athlete, Sport, Team } from '@/types';

interface PerfStat {
  id: string;
  stat_key: string;
  stat_label: string;
  stat_value: number;
  unit: string;
}

interface PerfRecord {
  id: string;
  athlete_id: string;
  team_id?: string | null;
  sport_id: string | null;
  recorded_date: string;
  overall_rating: number | null;
  notes: string | null;
  athletes?: { id: string; full_name: string; student_id_number?: string } | null;
  sports?: { id: string; name: string } | null;
  performance_statistics: PerfStat[];
}

interface AchievementRow {
  id: string;
  athlete_id?: string;
  tournament_id?: string | null;
  title: string;
  category: string;
  award_date: string;
  description?: string | null;
  athletes?: { full_name: string } | null;
}

export function PerformancePage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator', 'coach');
  const canDelete = hasRole('super_admin', 'sports_coordinator');

  const [athleteFilter, setAthleteFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPerf, setEditingPerf] = useState<PerfRecord | null>(null);
  const [achModal, setAchModal] = useState(false);
  const [editingAch, setEditingAch] = useState<AchievementRow | null>(null);
  const [deletePerfTarget, setDeletePerfTarget] = useState<PerfRecord | null>(null);
  const [deleteAchTarget, setDeleteAchTarget] = useState<AchievementRow | null>(null);

  const [form, setForm] = useState({
    athlete_id: '',
    team_id: '',
    sport_id: '',
    recorded_date: new Date().toISOString().slice(0, 10),
    overall_rating: '8.5',
    notes: '',
  });
  const [statValues, setStatValues] = useState<Record<string, string>>({});
  const [achForm, setAchForm] = useState({
    athlete_id: '',
    tournament_id: '',
    title: '',
    category: 'MVP / Award',
    award_date: new Date().toISOString().slice(0, 10),
    description: '',
  });

  const { data: records = [], isLoading } = useQuery({
    queryKey: ['performance', athleteFilter],
    queryFn: () =>
      api.get<PerfRecord[]>(`/api/performance${athleteFilter ? `?athlete_id=${athleteFilter}` : ''}`),
  });
  const { data: athletes = [] } = useQuery({ queryKey: ['athletes'], queryFn: () => api.get<Athlete[]>('/api/athletes') });
  const { data: sports = [] } = useQuery({ queryKey: ['sports'], queryFn: () => api.get<Sport[]>('/api/sports') });
  const { data: teams = [] } = useQuery({ queryKey: ['teams'], queryFn: () => api.get<Team[]>('/api/teams') });
  const { data: tournaments = [] } = useQuery({
    queryKey: ['tournaments'],
    queryFn: () => api.get<Array<{ id: string; name: string }>>('/api/tournaments'),
  });
  const { data: achievements = [] } = useQuery({
    queryKey: ['achievements'],
    queryFn: () => api.get<AchievementRow[]>('/api/performance/achievements'),
  });

  const selectedSport = useMemo(
    () => sports.find((s) => s.id === form.sport_id) || sports[0],
    [sports, form.sport_id]
  );

  const chartData = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of records) {
      for (const st of r.performance_statistics || []) {
        totals.set(st.stat_label, (totals.get(st.stat_label) || 0) + Number(st.stat_value || 0));
      }
    }
    return [...totals.entries()].map(([metric, total]) => ({ metric, total }));
  }, [records]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const schema = selectedSport?.stat_schema || [{ key: 'points', label: 'Points', unit: 'pts' }];
      const stats = schema.map((s) => ({
        stat_key: s.key,
        stat_label: s.label,
        stat_value: Number(statValues[s.key] || 0),
        unit: s.unit || '',
      }));
      const payload = {
        athlete_id: form.athlete_id,
        team_id: form.team_id || null,
        sport_id: form.sport_id || selectedSport?.id || null,
        recorded_date: form.recorded_date,
        overall_rating: form.overall_rating ? Number(form.overall_rating) : null,
        notes: form.notes || null,
        stats,
      };
      if (editingPerf) return api.patch(`/api/performance/${editingPerf.id}`, payload);
      return api.post('/api/performance', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['performance'] });
      notify(editingPerf ? 'Performance record updated' : 'Performance record logged cleanly');
      setModalOpen(false);
      setEditingPerf(null);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Unable to save stats', 'error'),
  });

  const saveAchievement = useMutation({
    mutationFn: () => {
      const payload = {
        ...achForm,
        tournament_id: achForm.tournament_id || null,
      };
      if (editingAch) return api.patch(`/api/performance/achievements/${editingAch.id}`, payload);
      return api.post('/api/performance/achievements', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['achievements'] });
      notify(editingAch ? 'Achievement updated' : 'Athlete achievement recorded');
      setAchModal(false);
      setEditingAch(null);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const deleteAchievement = useMutation({
    mutationFn: (id: string) => api.delete(`/api/performance/achievements/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['achievements'] });
      notify('Achievement deleted');
      setDeleteAchTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/performance/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['performance'] });
      notify('Performance record deleted');
      setDeletePerfTarget(null);
    },
  });

  const cols: ColumnDef<PerfRecord>[] = [
    {
      key: 'athletes',
      header: 'Athlete',
      render: (r) => (
        <div>
          <p className="font-bold text-navy">{r.athletes?.full_name || 'Athlete'}</p>
          <p className="text-xs text-slate-500">{r.sports?.name || 'General'} · {formatDateOnly(r.recorded_date)}</p>
        </div>
      ),
    },
    {
      key: 'performance_statistics',
      header: 'Dynamic Sport Statistics',
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          {(r.performance_statistics || []).map((st) => (
            <Badge key={st.id} variant="info">
              {st.stat_label}: {st.stat_value} {st.unit}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'overall_rating',
      header: 'Rating',
      sortable: true,
      render: (r) => (
        <span className="font-extrabold text-navy">{r.overall_rating !== null ? `${r.overall_rating}/10` : '—'}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canEdit ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingPerf(r);
                setForm({
                  athlete_id: r.athlete_id,
                  team_id: r.team_id || '',
                  sport_id: r.sport_id || '',
                  recorded_date: r.recorded_date,
                  overall_rating: r.overall_rating !== null ? String(r.overall_rating) : '',
                  notes: r.notes || '',
                });
                const initialStats: Record<string, string> = {};
                for (const st of r.performance_statistics || []) {
                  initialStats[st.stat_key] = String(st.stat_value);
                }
                setStatValues(initialStats);
                setModalOpen(true);
              }}
              aria-label="Edit record"
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            {canDelete ? (
              <Button variant="ghost" size="icon" onClick={() => setDeletePerfTarget(r)} aria-label="Delete record">
                <Trash2 className="h-4 w-4 text-red-600" />
              </Button>
            ) : null}
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Athlete Performance Monitoring"
        description="Dynamic sport-specific metric tracking (Basketball, Volleyball, Football, Track & more) and athlete honors"
        actions={
          canEdit ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setEditingAch(null);
                  setAchForm({
                    athlete_id: athletes[0]?.id || '',
                    tournament_id: tournaments[0]?.id || '',
                    title: '',
                    category: 'MVP / Award',
                    award_date: new Date().toISOString().slice(0, 10),
                    description: '',
                  });
                  setAchModal(true);
                }}
              >
                <Award className="h-4 w-4" />
                Log Achievement
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setEditingPerf(null);
                  setForm({
                    athlete_id: athletes[0]?.id || '',
                    team_id: teams[0]?.id || '',
                    sport_id: sports[0]?.id || '',
                    recorded_date: new Date().toISOString().slice(0, 10),
                    overall_rating: '8.5',
                    notes: '',
                  });
                  setStatValues({});
                  setModalOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Record Performance
              </Button>
            </div>
          ) : null
        }
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-sports" /> Aggregate Metric Totals
            </CardTitle>
            <CardDescription>Computed live from recorded sport-specific statistics</CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                Record performance stats to populate comparison charts.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="metric" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="total" name="Cumulative Value" fill="#142B4A" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-4 w-4 text-accent" /> Recent Achievements
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
            {achievements.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No awards logged yet.</p>
            ) : (
              achievements.map((a) => (
                <div key={a.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-navy">{a.title}</p>
                    <p className="text-slate-500">
                      {a.athletes?.full_name || 'Athlete'} · {a.category} · {formatDateOnly(a.award_date)}
                    </p>
                  </div>
                  {canEdit ? (
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          setEditingAch(a);
                          setAchForm({
                            athlete_id: a.athlete_id || athletes[0]?.id || '',
                            tournament_id: a.tournament_id || '',
                            title: a.title,
                            category: a.category,
                            award_date: a.award_date,
                            description: a.description || '',
                          });
                          setAchModal(true);
                        }}
                        aria-label="Edit achievement"
                      >
                        <Pencil className="h-3.5 w-3.5 text-sports" />
                      </Button>
                      {canDelete ? (
                        <Button variant="ghost" size="icon" onClick={() => setDeleteAchTarget(a)} aria-label="Delete achievement">
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <DataTable
        caption="Athlete performance log"
        rows={records}
        columns={cols}
        rowKey={(r) => r.id}
        loading={isLoading}
        filterSlot={
          <Select
            aria-label="Filter by athlete"
            value={athleteFilter}
            onChange={(e) => setAthleteFilter(e.target.value)}
            className="w-56"
          >
            <option value="">All Student-Athletes</option>
            {athletes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.full_name}
              </option>
            ))}
          </Select>
        }
      />

      <ModalDialog
        open={modalOpen}
        onOpenChange={(v) => {
          setModalOpen(v);
          if (!v) setEditingPerf(null);
        }}
        title={editingPerf ? 'Edit Performance Record' : 'Record Athlete Performance'}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveMutation.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="pf-ath" label="Student-Athlete" required>
              <Select id="pf-ath" required value={form.athlete_id} onChange={(e) => setForm({ ...form, athlete_id: e.target.value })}>
                <option value="">Choose athlete...</option>
                {athletes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="pf-sport" label="Sport (Loads Custom Stat Fields)" required>
              <Select
                id="pf-sport"
                required
                value={form.sport_id}
                onChange={(e) => {
                  setForm({ ...form, sport_id: e.target.value });
                  setStatValues({});
                }}
              >
                {sports.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="pf-date" label="Date" required>
              <Input id="pf-date" type="date" required value={form.recorded_date} onChange={(e) => setForm({ ...form, recorded_date: e.target.value })} />
            </FormField>
            <FormField id="pf-rate" label="Coach Rating (0–10)">
              <Input id="pf-rate" type="number" step="0.1" min={0} max={10} value={form.overall_rating} onChange={(e) => setForm({ ...form, overall_rating: e.target.value })} />
            </FormField>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <p className="text-xs font-bold uppercase text-navy">{selectedSport?.name || 'Sport'} Metrics Schema</p>
            <div className="grid sm:grid-cols-3 gap-2.5">
              {(selectedSport?.stat_schema || [{ key: 'points', label: 'Points', unit: 'pts' }]).map((st) => (
                <FormField key={st.key} id={`stat-${st.key}`} label={`${st.label} (${st.unit || 'val'})`}>
                  <Input
                    id={`stat-${st.key}`}
                    type="number"
                    step="0.01"
                    value={statValues[st.key] || '0'}
                    onChange={(e) => setStatValues((prev) => ({ ...prev, [st.key]: e.target.value }))}
                  />
                </FormField>
              ))}
            </div>
          </div>
          <FormField id="pf-notes" label="Coach Evaluation Notes">
            <Textarea id="pf-notes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveMutation.isPending}>Save Performance</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={achModal}
        onOpenChange={(v) => {
          setAchModal(v);
          if (!v) setEditingAch(null);
        }}
        title={editingAch ? 'Edit Athlete Achievement' : 'Log Athlete Achievement / Award'}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveAchievement.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ach-ath" label="Student-Athlete" required>
              <Select id="ach-ath" required value={achForm.athlete_id} onChange={(e) => setAchForm({ ...achForm, athlete_id: e.target.value })}>
                <option value="">Choose athlete...</option>
                {athletes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="ach-tourn" label="Tournament (Optional)">
              <Select id="ach-tourn" value={achForm.tournament_id} onChange={(e) => setAchForm({ ...achForm, tournament_id: e.target.value })}>
                <option value="">General Honor</option>
                {tournaments.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="ach-title" label="Award Title" required>
              <Input id="ach-title" required value={achForm.title} onChange={(e) => setAchForm({ ...achForm, title: e.target.value })} placeholder="Finals MVP" />
            </FormField>
            <FormField id="ach-cat" label="Category">
              <Input id="ach-cat" value={achForm.category} onChange={(e) => setAchForm({ ...achForm, category: e.target.value })} />
            </FormField>
            <FormField id="ach-date" label="Award Date">
              <Input id="ach-date" type="date" value={achForm.award_date} onChange={(e) => setAchForm({ ...achForm, award_date: e.target.value })} />
            </FormField>
          </div>
          <FormField id="ach-desc" label="Notes">
            <Textarea id="ach-desc" value={achForm.description} onChange={(e) => setAchForm({ ...achForm, description: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAchModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveAchievement.isPending}>Save Achievement</Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deletePerfTarget)}
        onOpenChange={(v) => !v && setDeletePerfTarget(null)}
        title="Delete Performance Record"
        message={`Delete performance entry for ${deletePerfTarget?.athletes?.full_name || 'athlete'}?`}
        confirmLabel="Delete"
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deletePerfTarget) deleteMutation.mutate(deletePerfTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteAchTarget)}
        onOpenChange={(v) => !v && setDeleteAchTarget(null)}
        title="Delete Achievement"
        message={`Permanently delete achievement "${deleteAchTarget?.title}"?`}
        confirmLabel="Delete"
        loading={deleteAchievement.isPending}
        onConfirm={() => {
          if (deleteAchTarget) deleteAchievement.mutate(deleteAchTarget.id);
        }}
      />
    </div>
  );
}
