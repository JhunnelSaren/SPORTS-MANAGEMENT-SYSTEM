import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly } from '@/lib/utils';
import type { Coach, Team } from '@/types';

interface CoachWithRelations extends Coach {
  assigned_teams?: Array<{ id: string; role_type: string; teams?: { id: string; name: string; division: string } | null }>;
  training_sessions?: Array<{ id: string; title: string; session_date: string; status: string }>;
}

const EMPTY_COACH = {
  full_name: '',
  email: '',
  phone: '',
  specialization: '',
  years_experience: '1',
  certification: '',
  bio: '',
  status: 'active' as Coach['status'],
};

export function CoachesPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator');
  const isSuperAdmin = hasRole('super_admin');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CoachWithRelations | null>(null);
  const [form, setForm] = useState(EMPTY_COACH);
  const [assignCoach, setAssignCoach] = useState<CoachWithRelations | null>(null);
  const [assignTeamId, setAssignTeamId] = useState('');
  const [assignRole, setAssignRole] = useState('head_coach');
  const [deleteTarget, setDeleteTarget] = useState<CoachWithRelations | null>(null);

  const { data: coaches = [], isLoading, error } = useQuery({
    queryKey: ['coaches'],
    queryFn: () => api.get<CoachWithRelations[]>('/api/coaches'),
  });
  const { data: teams = [] } = useQuery({ queryKey: ['teams'], queryFn: () => api.get<Team[]>('/api/teams') });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        years_experience: Number(form.years_experience || 0),
        email: form.email || null,
      };
      if (editing) return api.patch(`/api/coaches/${editing.id}`, payload);
      return api.post('/api/coaches', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coaches'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editing ? 'Coach profile updated' : 'Coach registered');
      setModalOpen(false);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Unable to save coach', 'error'),
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/coaches/${assignCoach?.id}/assign-team`, {
        team_id: assignTeamId,
        role_type: assignRole,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coaches'] });
      qc.invalidateQueries({ queryKey: ['teams'] });
      notify('Coach assigned to team');
      setAssignCoach(null);
    },
    onError: (err) => notify('Assignment failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/coaches/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coaches'] });
      notify(isSuperAdmin ? 'Coach deleted permanently' : 'Coach archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Delete / Archive failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const unassignMutation = useMutation({
    mutationFn: ({ coachId, teamId }: { coachId: string; teamId: string }) =>
      api.delete(`/api/coaches/${coachId}/assign-team/${teamId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['coaches'] });
      qc.invalidateQueries({ queryKey: ['teams'] });
      notify('Team assignment removed');
    },
    onError: (err) => notify('Unassign failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const columns: ColumnDef<CoachWithRelations>[] = [
    {
      key: 'full_name',
      header: 'Coach',
      sortable: true,
      render: (c) => (
        <div>
          <p className="font-bold text-navy">{c.full_name}</p>
          <p className="text-xs text-slate-500">{c.email || c.phone || 'No contact'}</p>
        </div>
      ),
    },
    {
      key: 'specialization',
      header: 'Specialization & Exp',
      sortable: true,
      render: (c) => (
        <div>
          <p className="font-medium">{c.specialization || 'General Athletics'}</p>
          <p className="text-xs text-slate-500">
            {c.years_experience} yr(s) · {c.certification || 'Certified'}
          </p>
        </div>
      ),
    },
    {
      key: 'assigned_teams',
      header: 'Assigned Teams',
      render: (c) =>
        c.assigned_teams && c.assigned_teams.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {c.assigned_teams.map((a) => (
              <Badge key={a.id} variant="info">
                <span>
                  {a.teams?.name || 'Team'} ({a.role_type.replace('_', ' ')})
                </span>
                {canEdit && a.teams?.id ? (
                  <button
                    type="button"
                    aria-label={`Unassign ${a.teams.name}`}
                    onClick={() => unassignMutation.mutate({ coachId: c.id, teamId: a.teams!.id })}
                    className="ml-1 rounded-full hover:bg-blue-200/70 p-0.5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                ) : null}
              </Badge>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-400">None assigned</span>
        ),
    },
    {
      key: 'training_sessions',
      header: 'Training Sessions',
      render: (c) =>
        c.training_sessions && c.training_sessions.length > 0 ? (
          <span className="text-xs font-semibold text-navy">
            {c.training_sessions.length} scheduled (Next: {formatDateOnly(c.training_sessions[0].session_date)})
          </span>
        ) : (
          <span className="text-xs text-slate-400">0 sessions</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (c) => <Badge variant={statusVariant(c.status)}>{c.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (c) =>
        canEdit ? (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setAssignCoach(c);
                setAssignTeamId(teams[0]?.id || '');
              }}
              aria-label={`Assign ${c.full_name} to team`}
              title="Assign to team"
            >
              <Link2 className="h-4 w-4 text-emerald-600" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(c);
                setForm({
                  full_name: c.full_name,
                  email: c.email || '',
                  phone: c.phone || '',
                  specialization: c.specialization || '',
                  years_experience: String(c.years_experience || 0),
                  certification: c.certification || '',
                  bio: c.bio || '',
                  status: c.status || 'active',
                });
                setModalOpen(true);
              }}
              aria-label={`Edit ${c.full_name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(c)} aria-label={`Archive ${c.full_name}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Read-only</span>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Coach Management"
        description="Register coaches, track specializations & experience, and manage team assignments"
        actions={
          canEdit ? (
            <Button
              variant="primary"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_COACH);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Register Coach
            </Button>
          ) : null
        }
      />

      <DataTable
        caption="Registered coaches directory"
        rows={coaches}
        columns={columns}
        rowKey={(c) => c.id}
        loading={isLoading}
        error={error instanceof Error ? error.message : null}
        searchPlaceholder="Search coaches by name or specialization..."
      />

      <ModalDialog open={modalOpen} onOpenChange={setModalOpen} title={editing ? 'Edit Coach' : 'Register Coach'}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="coach-name" label="Full Name" required>
              <Input
                id="coach-name"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </FormField>
            <FormField id="coach-spec" label="Sport Specialization">
              <Input
                id="coach-spec"
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                placeholder="e.g. Basketball & Conditioning"
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="coach-email" label="Email">
              <Input
                id="coach-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </FormField>
            <FormField id="coach-phone" label="Phone">
              <Input
                id="coach-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </FormField>
            <FormField id="coach-exp" label="Experience (Years)">
              <Input
                id="coach-exp"
                type="number"
                min={0}
                value={form.years_experience}
                onChange={(e) => setForm({ ...form, years_experience: e.target.value })}
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="coach-cert" label="Coaching Certification / License">
              <Input
                id="coach-cert"
                value={form.certification}
                onChange={(e) => setForm({ ...form, certification: e.target.value })}
              />
            </FormField>
            <FormField id="coach-stat" label="Status">
              <Select
                id="coach-stat"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as Coach['status'] })}
              >
                <option value="active">Active</option>
                <option value="on_leave">On Leave</option>
                <option value="inactive">Inactive</option>
              </Select>
            </FormField>
          </div>

          <FormField id="coach-bio" label="Biography / Notes">
            <Textarea id="coach-bio" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : 'Save Coach'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(assignCoach)}
        onOpenChange={(v) => !v && setAssignCoach(null)}
        title={`Assign Team — ${assignCoach?.full_name || ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            assignMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField id="asgn-team" label="Team" required>
            <Select id="asgn-team" required value={assignTeamId} onChange={(e) => setAssignTeamId(e.target.value)}>
              <option value="">Choose team...</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.division})
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="asgn-role" label="Coaching Role">
            <Select id="asgn-role" value={assignRole} onChange={(e) => setAssignRole(e.target.value)}>
              <option value="head_coach">Head Coach</option>
              <option value="assistant_coach">Assistant Coach</option>
              <option value="trainer">Strength / Conditioning Trainer</option>
            </Select>
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAssignCoach(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="secondary" disabled={assignMutation.isPending}>
              {assignMutation.isPending ? 'Assigning...' : 'Assign Coach'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Archive Coach"
        message={`Archive coach record for ${deleteTarget?.full_name}?`}
        confirmLabel="Archive"
        loading={archiveMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) archiveMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
