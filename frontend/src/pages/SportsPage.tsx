import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import type { Sport } from '@/types';

const EMPTY_SPORT = {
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
};

export function SportsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Sport | null>(null);
  const [form, setForm] = useState(EMPTY_SPORT);
  const [deleteTarget, setDeleteTarget] = useState<Sport | null>(null);

  const { data: sports = [], isLoading, error } = useQuery({
    queryKey: ['sports'],
    queryFn: () => api.get<Sport[]>('/api/sports'),
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const divisions = form.divisionsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const stat_schema = form.statsText
        .split(',')
        .map((entry) => {
          const [key, label, unit] = entry.split(':').map((x) => x.trim());
          if (!key) return null;
          return { key: key.toLowerCase().replace(/\s+/g, '_'), label: label || key, unit: unit || '' };
        })
        .filter((x): x is { key: string; label: string; unit: string } => Boolean(x));

      const payload = {
        name: form.name,
        sport_code: form.sport_code || null,
        category: form.category,
        participant_type: form.participant_type,
        scoring_type: form.scoring_type,
        min_players: Number(form.min_players || 1),
        max_players: Number(form.max_players || 15),
        divisions: divisions.length ? divisions : ['Open'],
        stat_schema: stat_schema.length ? stat_schema : [{ key: 'points', label: 'Points', unit: 'pts' }],
        description: form.description || null,
      };
      if (editing) return api.patch(`/api/sports/${editing.id}`, payload);
      return api.post('/api/sports', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sports'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editing ? 'Sport updated' : 'Sport category created');
      setModalOpen(false);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Unable to save sport', 'error'),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/sports/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sports'] });
      notify('Sport archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Archive failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const columns: ColumnDef<Sport>[] = [
    {
      key: 'name',
      header: 'Sport Category',
      sortable: true,
      render: (s) => (
        <div>
          <p className="font-bold text-navy">
            {s.name} {s.sport_code ? <span className="text-xs font-mono text-slate-400">({s.sport_code})</span> : null}
          </p>
          <p className="text-xs text-slate-500">{s.description || 'Configured collegiate sport'}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Classification',
      sortable: true,
      render: (s) => (
        <div className="space-y-1">
          <Badge variant="outline">{s.category.replaceAll('_', ' ')}</Badge>
          <p className="text-[11px] text-slate-500">
            {s.participant_type} · {s.scoring_type}
          </p>
        </div>
      ),
    },
    {
      key: 'min_players',
      header: 'Roster Bounds',
      render: (s) => <span className="text-xs font-semibold">{s.min_players}–{s.max_players} players</span>,
    },
    {
      key: 'stat_schema',
      header: 'Performance Stat Schema',
      render: (s) => (
        <div className="flex flex-wrap gap-1 max-w-xs">
          {(s.stat_schema || []).slice(0, 4).map((st) => (
            <Badge key={st.key} variant="info">
              {st.label}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) =>
        canEdit ? (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(s);
                setForm({
                  name: s.name,
                  sport_code: s.sport_code || '',
                  category: s.category,
                  participant_type: s.participant_type,
                  scoring_type: s.scoring_type,
                  min_players: String(s.min_players),
                  max_players: String(s.max_players),
                  divisionsText: (s.divisions || []).join(', '),
                  statsText: (s.stat_schema || []).map((x) => `${x.key}:${x.label}:${x.unit}`).join(', '),
                  description: s.description || '',
                });
                setModalOpen(true);
              }}
              aria-label={`Edit ${s.name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(s)} aria-label={`Archive ${s.name}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">View only</span>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Sports Categories & Stat Schemas"
        description="Configure sports, scoring rules, roster limits, divisions, and custom athletic performance metrics"
        actions={
          canEdit ? (
            <Button
              variant="primary"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_SPORT);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add Sport Category
            </Button>
          ) : null
        }
      />

      <DataTable
        caption="Configured sports categories"
        rows={sports}
        columns={columns}
        rowKey={(s) => s.id}
        loading={isLoading}
        error={error instanceof Error ? error.message : null}
        searchPlaceholder="Search sports or scoring modes..."
      />

      <ModalDialog open={modalOpen} onOpenChange={setModalOpen} title={editing ? 'Edit Sport Category' : 'Add Sport Category'}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="sp-name" label="Sport Name" required>
              <Input
                id="sp-name"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Volleyball"
              />
            </FormField>
            <FormField id="sp-code" label="Sport Code">
              <Input
                id="sp-code"
                maxLength={12}
                value={form.sport_code}
                onChange={(e) => setForm({ ...form, sport_code: e.target.value.toUpperCase() })}
                placeholder="VBL"
              />
            </FormField>
            <FormField id="sp-cat" label="Classification">
              <Select id="sp-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="team_ball_net">Team / Ball / Net</option>
                <option value="individual_dual_combat">Individual / Dual / Combat</option>
                <option value="timed_measured_race">Timed / Measured Race</option>
                <option value="mind_judged_esports">Mind / Judged / Esports</option>
              </Select>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <FormField id="sp-part" label="Participant Type">
              <Select
                id="sp-part"
                value={form.participant_type}
                onChange={(e) => setForm({ ...form, participant_type: e.target.value })}
              >
                <option value="team">Team</option>
                <option value="individual">Individual</option>
                <option value="doubles">Doubles</option>
              </Select>
            </FormField>
            <FormField id="sp-score" label="Scoring Mode">
              <Select
                id="sp-score"
                value={form.scoring_type}
                onChange={(e) => setForm({ ...form, scoring_type: e.target.value })}
              >
                <option value="points">Points</option>
                <option value="sets">Sets</option>
                <option value="rounds">Rounds</option>
                <option value="time_asc">Time (Lowest Wins)</option>
                <option value="distance_desc">Distance (Highest Wins)</option>
                <option value="match_points">Match Points</option>
                <option value="judged_score">Judged Score</option>
              </Select>
            </FormField>
            <FormField id="sp-min" label="Min Players">
              <Input
                id="sp-min"
                type="number"
                min={1}
                value={form.min_players}
                onChange={(e) => setForm({ ...form, min_players: e.target.value })}
              />
            </FormField>
            <FormField id="sp-max" label="Max Players">
              <Input
                id="sp-max"
                type="number"
                min={1}
                value={form.max_players}
                onChange={(e) => setForm({ ...form, max_players: e.target.value })}
              />
            </FormField>
          </div>

          <FormField id="sp-divs" label="Divisions (comma-separated)">
            <Input
              id="sp-divs"
              value={form.divisionsText}
              onChange={(e) => setForm({ ...form, divisionsText: e.target.value })}
            />
          </FormField>

          <FormField
            id="sp-stats"
            label="Custom Performance Metrics Schema (key:Label:unit, comma-separated)"
            hint="Used dynamically when coaches record athlete performance stats"
          >
            <Input
              id="sp-stats"
              value={form.statsText}
              onChange={(e) => setForm({ ...form, statsText: e.target.value })}
            />
          </FormField>

          <FormField id="sp-desc" label="Description">
            <Textarea
              id="sp-desc"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : 'Save Sport'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Archive Sport Category"
        message={`Archive "${deleteTarget?.name}"? Existing tournament data remains preserved.`}
        confirmLabel="Archive Sport"
        loading={archiveMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) archiveMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
