import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';
import { formatDateOnly } from '@/lib/utils';
import type { Athlete, Sport } from '@/types';

const EMPTY_FORM = {
  student_id_number: '',
  first_name: '',
  last_name: '',
  course: '',
  year_level: '',
  section: '',
  date_of_birth: '',
  gender: 'Male' as Athlete['gender'],
  contact_number: '',
  email: '',
  emergency_contact_name: '',
  emergency_contact_phone: '',
  height_cm: '',
  weight_kg: '',
  jersey_number: '',
  position: '',
  primary_sport_id: '',
  photo_url: '',
  status: 'ACTIVE' as Athlete['status'],
  notes: '',
};

export function AthletesPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canEdit = hasRole('super_admin', 'sports_coordinator');
  const isSuperAdmin = hasRole('super_admin');

  const [statusFilter, setStatusFilter] = useState('');
  const [sportFilter, setSportFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Athlete | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Athlete | null>(null);

  const { data: athletes = [], isLoading, error } = useQuery({
    queryKey: ['athletes'],
    queryFn: () => api.get<Athlete[]>('/api/athletes'),
  });

  const { data: sports = [] } = useQuery({
    queryKey: ['sports'],
    queryFn: () => api.get<Sport[]>('/api/sports'),
  });

  const { data: detailData } = useQuery({
    queryKey: ['athlete-detail', detailId],
    queryFn: () =>
      api.get<{
        athlete: Athlete;
        teams: Array<{ id: string; jersey_number: number | null; position: string | null; teams?: { name: string; division: string } }>;
        performance: Array<{ id: string; recorded_date: string; notes: string | null }>;
        achievements: Array<{ id: string; title: string; category: string; award_date: string | null }>;
      }>(`/api/athletes/${detailId}`),
    enabled: Boolean(detailId),
  });

  const sportMap = useMemo(() => Object.fromEntries(sports.map((s) => [s.id, s.name])), [sports]);

  const filteredRows = useMemo(() => {
    return athletes.filter((a) => {
      if (statusFilter && a.status !== statusFilter) return false;
      if (sportFilter && a.primary_sport_id !== sportFilter) return false;
      return true;
    });
  }, [athletes, statusFilter, sportFilter]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        ...form,
        height_cm: form.height_cm ? Number(form.height_cm) : null,
        weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
        jersey_number: form.jersey_number ? Number(form.jersey_number) : null,
        primary_sport_id: form.primary_sport_id || null,
        date_of_birth: form.date_of_birth || null,
        email: form.email || null,
        photo_url: form.photo_url || null,
      };
      if (editing) {
        return api.patch<Athlete>(`/api/athletes/${editing.id}`, payload);
      }
      return api.post<Athlete>('/api/athletes', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['athletes'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editing ? 'Athlete profile updated' : 'Student-athlete registered');
      setModalOpen(false);
    },
    onError: (err) => {
      notify('Could not save athlete', err instanceof Error ? err.message : 'Error saving record', 'error');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/athletes/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['athletes'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(isSuperAdmin ? 'Athlete deleted cleanly' : 'Athlete archived', isSuperAdmin ? undefined : 'Record moved to archive cleanly.');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Delete / Archive failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (a: Athlete) => {
    setEditing(a);
    setForm({
      student_id_number: a.student_id_number || '',
      first_name: a.first_name || a.full_name.split(' ')[0] || '',
      last_name: a.last_name || a.full_name.split(' ').slice(1).join(' ') || '',
      course: a.course || '',
      year_level: a.year_level || '',
      section: a.section || '',
      date_of_birth: a.date_of_birth || '',
      gender: a.gender || 'Open',
      contact_number: a.contact_number || '',
      email: a.email || '',
      emergency_contact_name: a.emergency_contact_name || '',
      emergency_contact_phone: a.emergency_contact_phone || '',
      height_cm: a.height_cm ? String(a.height_cm) : '',
      weight_kg: a.weight_kg ? String(a.weight_kg) : '',
      jersey_number: a.jersey_number !== null && a.jersey_number !== undefined ? String(a.jersey_number) : '',
      position: a.position || '',
      primary_sport_id: a.primary_sport_id || '',
      photo_url: a.photo_url || '',
      status: a.status || 'ACTIVE',
      notes: a.notes || '',
    });
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadPublicMedia('athletes', file);
      setForm((f) => ({ ...f, photo_url: url }));
      notify('Profile photo uploaded');
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const columns: ColumnDef<Athlete>[] = [
    {
      key: 'student_id_number',
      header: 'Student ID',
      sortable: true,
      render: (a) => <span className="font-mono text-xs font-semibold text-navy">{a.student_id_number || '—'}</span>,
    },
    {
      key: 'full_name',
      header: 'Student-Athlete',
      sortable: true,
      searchValue: (a) => `${a.full_name} ${a.email || ''} ${a.course || ''}`,
      render: (a) => (
        <div className="flex items-center gap-2.5">
          {a.photo_url ? (
            <img src={a.photo_url} alt={a.full_name} className="h-8 w-8 rounded-full object-cover border border-slate-200" />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy/10 text-xs font-bold text-navy">
              {a.full_name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <p className="font-semibold text-navy">{a.full_name}</p>
            <p className="text-xs text-slate-500">
              {[a.course, a.year_level, a.section].filter(Boolean).join(' · ') || 'No course listed'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'primary_sport_id',
      header: 'Primary Sport',
      sortable: true,
      sortValue: (a) => (a.primary_sport_id ? sportMap[a.primary_sport_id] || '' : ''),
      render: (a) => (
        <span>{a.primary_sport_id ? sportMap[a.primary_sport_id] || 'Assigned' : '—'}</span>
      ),
    },
    {
      key: 'jersey_number',
      header: 'Jersey / Pos',
      render: (a) => (
        <span className="text-xs text-slate-600">
          {a.jersey_number !== null && a.jersey_number !== undefined ? `#${a.jersey_number}` : '—'}{' '}
          {a.position ? `· ${a.position}` : ''}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (a) => <Badge variant={statusVariant(a.status)}>{a.status}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) => (
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={() => setDetailId(a.id)} aria-label={`View ${a.full_name}`}>
            <Eye className="h-4 w-4 text-slate-600" />
          </Button>
          {canEdit ? (
            <>
              <Button variant="ghost" size="icon" onClick={() => openEdit(a)} aria-label={`Edit ${a.full_name}`}>
                <Pencil className="h-4 w-4 text-sports" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDeleteTarget(a)}
                aria-label={`Archive ${a.full_name}`}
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
    <div>
      <PageHeader
        title="Student-Athlete Management"
        description="Register athletes, verify eligibility, prevent duplicate Student IDs, and manage athletic profiles"
        actions={
          canEdit ? (
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Register Athlete
            </Button>
          ) : null
        }
      />

      <DataTable
        caption="Registered student athletes"
        rows={filteredRows}
        columns={columns}
        rowKey={(a) => a.id}
        loading={isLoading}
        error={error instanceof Error ? error.message : null}
        searchPlaceholder="Search by name, Student ID, course, or position..."
        filterSlot={
          <>
            <Select
              aria-label="Filter by sport"
              value={sportFilter}
              onChange={(e) => setSportFilter(e.target.value)}
              className="w-40"
            >
              <option value="">All Sports</option>
              {sports.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-40"
            >
              <option value="">All Statuses</option>
              {['ACTIVE', 'INACTIVE', 'INJURED', 'GRADUATED', 'TRANSFERRED'].map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </Select>
          </>
        }
      />

      {/* Create / Edit Modal */}
      <ModalDialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Edit Student-Athlete' : 'Register Student-Athlete'}
        description="Unique Student ID enforcement applies automatically across active athletes."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="ath-sid" label="Student ID" required>
              <Input
                id="ath-sid"
                required
                value={form.student_id_number}
                onChange={(e) => setForm({ ...form, student_id_number: e.target.value })}
                placeholder="e.g. 2026-00142"
              />
            </FormField>
            <FormField id="ath-fn" label="First Name" required>
              <Input
                id="ath-fn"
                required
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
              />
            </FormField>
            <FormField id="ath-ln" label="Last Name" required>
              <Input
                id="ath-ln"
                required
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="ath-course" label="Course / Program">
              <Input
                id="ath-course"
                value={form.course}
                onChange={(e) => setForm({ ...form, course: e.target.value })}
                placeholder="BSIT / BSCS"
              />
            </FormField>
            <FormField id="ath-year" label="Year Level">
              <Input
                id="ath-year"
                value={form.year_level}
                onChange={(e) => setForm({ ...form, year_level: e.target.value })}
                placeholder="3rd Year"
              />
            </FormField>
            <FormField id="ath-sec" label="Section">
              <Input
                id="ath-sec"
                value={form.section}
                onChange={(e) => setForm({ ...form, section: e.target.value })}
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="ath-dob" label="Date of Birth">
              <Input
                id="ath-dob"
                type="date"
                value={form.date_of_birth}
                onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })}
              />
            </FormField>
            <FormField id="ath-gen" label="Gender">
              <Select
                id="ath-gen"
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value as Athlete['gender'] })}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Open">Open</option>
                <option value="Other">Other</option>
              </Select>
            </FormField>
            <FormField id="ath-stat" label="Athlete Status">
              <Select
                id="ath-stat"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as Athlete['status'] })}
              >
                {['ACTIVE', 'INACTIVE', 'INJURED', 'GRADUATED', 'TRANSFERRED'].map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-4 gap-3">
            <FormField id="ath-sport" label="Primary Sport">
              <Select
                id="ath-sport"
                value={form.primary_sport_id}
                onChange={(e) => setForm({ ...form, primary_sport_id: e.target.value })}
              >
                <option value="">Select Sport</option>
                {sports.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="ath-jersey" label="Jersey #">
              <Input
                id="ath-jersey"
                type="number"
                value={form.jersey_number}
                onChange={(e) => setForm({ ...form, jersey_number: e.target.value })}
              />
            </FormField>
            <FormField id="ath-pos" label="Position">
              <Input
                id="ath-pos"
                value={form.position}
                onChange={(e) => setForm({ ...form, position: e.target.value })}
              />
            </FormField>
            <FormField id="ath-hw" label="Height (cm) / Weight (kg)">
              <div className="flex gap-1.5">
                <Input
                  id="ath-hw"
                  aria-label="Height cm"
                  placeholder="cm"
                  type="number"
                  value={form.height_cm}
                  onChange={(e) => setForm({ ...form, height_cm: e.target.value })}
                />
                <Input
                  aria-label="Weight kg"
                  placeholder="kg"
                  type="number"
                  value={form.weight_kg}
                  onChange={(e) => setForm({ ...form, weight_kg: e.target.value })}
                />
              </div>
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ath-email" label="Email">
              <Input
                id="ath-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </FormField>
            <FormField id="ath-phone" label="Contact Number">
              <Input
                id="ath-phone"
                type="tel"
                value={form.contact_number}
                onChange={(e) => setForm({ ...form, contact_number: e.target.value })}
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="ath-emname" label="Emergency Contact Name">
              <Input
                id="ath-emname"
                value={form.emergency_contact_name}
                onChange={(e) => setForm({ ...form, emergency_contact_name: e.target.value })}
              />
            </FormField>
            <FormField id="ath-emphone" label="Emergency Contact Phone">
              <Input
                id="ath-emphone"
                type="tel"
                value={form.emergency_contact_phone}
                onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })}
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 items-end">
            <FormField id="ath-photo" label="Profile Photo URL">
              <Input
                id="ath-photo"
                type="url"
                value={form.photo_url}
                onChange={(e) => setForm({ ...form, photo_url: e.target.value })}
                placeholder="https://... or upload on right"
              />
            </FormField>
            <div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-navy hover:bg-slate-100">
                <Upload className="h-4 w-4 text-sports" />
                <span>{uploading ? 'Uploading...' : 'Upload Photo to Storage'}</span>
                <input type="file" accept="image/*" className="sr-only" onChange={handlePhotoUpload} />
              </label>
            </div>
          </div>

          <FormField id="ath-notes" label="General Sports Notes">
            <Textarea
              id="ath-notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Register Athlete'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Detail Modal */}
      <ModalDialog
        open={Boolean(detailId)}
        onOpenChange={(v) => !v && setDetailId(null)}
        title="Athlete Profile & History"
      >
        {detailData ? (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-4 border-b border-slate-100 pb-4">
              {detailData.athlete.photo_url ? (
                <img
                  src={detailData.athlete.photo_url}
                  alt={detailData.athlete.full_name}
                  className="h-16 w-16 rounded-xl object-cover border"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-navy text-white font-bold text-xl">
                  {detailData.athlete.full_name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <h3 className="text-lg font-extrabold text-navy">{detailData.athlete.full_name}</h3>
                <p className="text-xs text-slate-500">
                  ID: {detailData.athlete.student_id_number || 'N/A'} · {detailData.athlete.course || '—'}{' '}
                  {detailData.athlete.year_level || ''}
                </p>
                <div className="mt-1.5 flex gap-2">
                  <Badge variant={statusVariant(detailData.athlete.status)}>{detailData.athlete.status}</Badge>
                  <Badge variant="outline">
                    DOB: {formatDateOnly(detailData.athlete.date_of_birth)}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-3.5">
              <div>
                <span className="text-slate-400 font-semibold">Height / Weight:</span>{' '}
                {detailData.athlete.height_cm || '—'} cm / {detailData.athlete.weight_kg || '—'} kg
              </div>
              <div>
                <span className="text-slate-400 font-semibold">Contact:</span>{' '}
                {detailData.athlete.contact_number || detailData.athlete.email || '—'}
              </div>
              <div className="col-span-2">
                <span className="text-slate-400 font-semibold">Emergency Contact:</span>{' '}
                {detailData.athlete.emergency_contact_name || '—'} ({detailData.athlete.emergency_contact_phone || '—'})
              </div>
            </div>

            <div>
              <h4 className="font-bold text-navy mb-2">Team Assignments ({detailData.teams.length})</h4>
              {detailData.teams.length === 0 ? (
                <p className="text-xs text-slate-500">Not assigned to any team yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {detailData.teams.map((t) => (
                    <Badge key={t.id} variant="info">
                      {t.teams?.name} ({t.teams?.division}) {t.jersey_number ? `#${t.jersey_number}` : ''}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-bold text-navy mb-2">Achievements ({detailData.achievements.length})</h4>
              {detailData.achievements.length === 0 ? (
                <p className="text-xs text-slate-500">No logged achievements yet.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {detailData.achievements.map((ach) => (
                    <li key={ach.id} className="rounded-lg border border-slate-200 px-3 py-2">
                      <span className="font-bold text-navy">{ach.title}</span> — {ach.category} (
                      {formatDateOnly(ach.award_date)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-500">Loading profile details...</p>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Archive Student-Athlete"
        message={`Archive ${deleteTarget?.full_name}? Historical match and performance records are preserved while hiding them from active rosters.`}
        confirmLabel="Archive Athlete"
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
