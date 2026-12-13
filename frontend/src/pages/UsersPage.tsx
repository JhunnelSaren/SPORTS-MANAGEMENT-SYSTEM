import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select } from '@/components/ui/input';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { CANONICAL_ROLES, ROLE_LABELS, type CanonicalRole } from '@/types';

interface ProfileRow {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
}

interface RoleRow {
  id: string;
  code: CanonicalRole;
  name: string;
  description: string | null;
}

interface PermissionRow {
  id: string;
  code: string;
  module: string;
  action: string;
  description: string | null;
}

export function UsersPage() {
  const { notify } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'users' | 'permissions'>('users');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProfileRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProfileRow | null>(null);

  const [form, setForm] = useState({
    username: '',
    email: '',
    full_name: '',
    role: 'student_athlete' as CanonicalRole,
    password: '',
    is_active: true,
  });

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get<ProfileRow[]>('/api/users'),
  });

  const { data: rolesData } = useQuery({
    queryKey: ['admin-roles'],
    queryFn: () =>
      api.get<{
        roles: RoleRow[];
        permissions: PermissionRow[];
        rolePermissions: Array<{ role_id: string; permission_id: string }>;
      }>('/api/roles'),
  });

  const [selectedRoleId, setSelectedRoleId] = useState('');
  const activeRoleId = selectedRoleId || rolesData?.roles[0]?.id || '';

  const saveUser = useMutation({
    mutationFn: () => {
      if (editing) {
        return api.patch(`/api/users/${editing.id}`, {
          username: form.username,
          full_name: form.full_name,
          role: form.role,
          is_active: form.is_active,
          new_password: form.password || '',
        });
      }
      return api.post('/api/users', {
        username: form.username,
        email: form.email || null,
        full_name: form.full_name,
        role: form.role,
        password: form.password,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      notify(editing ? 'Account updated' : 'User account created cleanly');
      setModalOpen(false);
    },
    onError: (err) => notify('User error', err instanceof Error ? err.message : 'Unable to save user', 'error'),
  });

  const toggleActive = useMutation({
    mutationFn: (u: ProfileRow) => api.patch(`/api/users/${u.id}`, { is_active: !u.is_active }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      notify('Account access status updated');
    },
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => api.delete(`/api/users/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      notify('User account removed');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const saveRolePerms = useMutation({
    mutationFn: (permIds: string[]) => api.put(`/api/roles/${activeRoleId}/permissions`, { permission_ids: permIds }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-roles'] });
      notify('Role permissions matrix updated');
    },
  });

  const activePermIds = new Set(
    (rolesData?.rolePermissions || []).filter((rp) => rp.role_id === activeRoleId).map((rp) => rp.permission_id)
  );

  const userCols: ColumnDef<ProfileRow>[] = [
    {
      key: 'username',
      header: 'Username & Name',
      sortable: true,
      render: (u) => (
        <div>
          <p className="font-bold text-navy">
            {u.full_name} <span className="text-xs font-mono text-slate-400">@{u.username}</span>
          </p>
          <p className="text-xs text-slate-500">{u.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Assigned Role',
      sortable: true,
      render: (u) => <Badge variant="info">{u.role}</Badge>,
    },
    {
      key: 'is_active',
      header: 'Access Status',
      sortable: true,
      render: (u) => (
        <Badge variant={statusVariant(u.is_active ? 'active' : 'cancelled')}>
          {u.is_active ? 'Active' : 'Deactivated'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (u) => {
        const isSingleAdmin = ['admin', 'super_admin'].includes(String(u.role || '').toLowerCase());
        return (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={isSingleAdmin}
              title={isSingleAdmin ? 'Sole System Administrator cannot be deactivated' : undefined}
              onClick={() => toggleActive.mutate(u)}
            >
              {u.is_active ? 'Deactivate' : 'Activate'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(u);
                setForm({
                  username: u.username,
                  email: u.email,
                  full_name: u.full_name,
                  role: (['super_admin', 'sports_coordinator', 'coach', 'student_athlete', 'referee', 'equipment_manager', 'medical_staff'].includes(u.role)
                    ? u.role
                    : u.role === 'admin'
                      ? 'super_admin'
                      : u.role === 'scorekeeper'
                        ? 'referee'
                        : 'student_athlete') as CanonicalRole,
                  password: '',
                  is_active: u.is_active,
                });
                setModalOpen(true);
              }}
              aria-label={`Edit ${u.username}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={isSingleAdmin}
              title={isSingleAdmin ? 'Sole System Administrator cannot be deleted' : undefined}
              onClick={() => setDeleteTarget(u)}
              aria-label={`Delete ${u.username}`}
            >
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="User & Role Management"
        description="Manage institutional accounts across all 7 roles, reset passwords, toggle active status, and configure RBAC permissions"
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setEditing(null);
              setForm({ username: '', email: '', full_name: '', role: 'student_athlete', password: '', is_active: true });
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Create Account
          </Button>
        }
      />

      <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'users'}
          onClick={() => setTab('users')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'users' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <KeyRound className="h-4 w-4" /> User Accounts ({users.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'permissions'}
          onClick={() => setTab('permissions')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'permissions' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ShieldCheck className="h-4 w-4" /> Roles &amp; Permissions Matrix
        </button>
      </div>

      {tab === 'users' ? (
        <DataTable caption="System user accounts" rows={users} columns={userCols} rowKey={(u) => u.id} loading={isLoading} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Role Permissions Matrix</CardTitle>
            <CardDescription>Toggle PostgreSQL role-permission grants per SC-SMS role</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Select
              aria-label="Select role"
              value={activeRoleId}
              onChange={(e) => setSelectedRoleId(e.target.value)}
              className="max-w-sm"
            >
              {(rolesData?.roles || []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </Select>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {(rolesData?.permissions || []).map((p) => {
                const granted = activePermIds.has(p.id);
                return (
                  <label
                    key={p.id}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer ${
                      granted ? 'border-sports bg-blue-50/50' : 'border-slate-200 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={granted}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...activePermIds, p.id]
                          : [...activePermIds].filter((id) => id !== p.id);
                        saveRolePerms.mutate(next);
                      }}
                    />
                    <div>
                      <p className="font-bold text-navy">{p.code}</p>
                      <p className="text-slate-500">{p.description || `${p.module}:${p.action}`}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      <ModalDialog open={modalOpen} onOpenChange={setModalOpen} title={editing ? 'Update Account & Access' : 'Create User Account'}>
        <form onSubmit={(e) => { e.preventDefault(); saveUser.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="us-un" label="Username" required>
              <Input
                id="us-un"
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
                autoCapitalize="none"
                spellCheck={false}
              />
            </FormField>
            <FormField id="us-fn" label="Full Name" required>
              <Input id="us-fn" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </FormField>
          </div>
          {!editing ? (
            <FormField id="us-em" label="Email (Defaults to username@sportsportal.com)">
              <Input id="us-em" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </FormField>
          ) : null}
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="us-role" label="Assigned Role" required>
              <Select
                id="us-role"
                value={form.role}
                disabled={Boolean(editing && ['admin', 'super_admin'].includes(String(editing.role || '').toLowerCase()))}
                onChange={(e) => setForm({ ...form, role: e.target.value as CanonicalRole })}
              >
                {CANONICAL_ROLES.filter((r) => {
                  if (r !== 'super_admin') return true;
                  const adminExists = users.some((u) => ['admin', 'super_admin'].includes(String(u.role || '').toLowerCase()));
                  if (!adminExists) return true;
                  return Boolean(editing && ['admin', 'super_admin'].includes(String(editing.role || '').toLowerCase()));
                }).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="us-pw" label={editing ? 'Reset Password (Leave blank to keep)' : 'Initial Password'} required={!editing}>
              <Input
                id="us-pw"
                type="password"
                required={!editing}
                minLength={6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveUser.isPending}>Save User</Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Delete User Account"
        message={`Permanently delete user @${deleteTarget?.username}? This cannot be undone.`}
        confirmLabel="Delete Account"
        loading={deleteUser.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteUser.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
