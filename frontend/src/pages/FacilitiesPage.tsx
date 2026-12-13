import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarPlus, Check, Pencil, Plus, Trash2, Wrench, X } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime, toDatetimeLocalValue } from '@/lib/utils';
import type { Team } from '@/types';

interface VenueRow {
  id: string;
  name: string;
  venue_type: string;
  surface_type: string;
  location: string;
  capacity: number;
  status: string;
  facilities_notes: string | null;
}

interface ReservationRow {
  id: string;
  venue_id: string;
  team_id?: string | null;
  title: string;
  purpose: string;
  start_time: string;
  end_time: string;
  status: string;
  venues?: { name: string } | null;
  teams?: { name: string } | null;
}

interface MaintenanceRow {
  id: string;
  venue_id: string;
  title: string;
  description?: string | null;
  scheduled_start: string;
  scheduled_end: string;
  status: string;
  venues?: { name: string } | null;
}

export function FacilitiesPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canManageVenues = hasRole('super_admin', 'sports_coordinator');
  const canManageMaint = hasRole('super_admin', 'sports_coordinator', 'equipment_manager');
  const canReserve = hasRole('super_admin', 'sports_coordinator', 'coach');
  const isSuperAdmin = hasRole('super_admin');

  const [tab, setTab] = useState<'venues' | 'reservations' | 'maintenance'>('venues');
  const [venueModal, setVenueModal] = useState(false);
  const [editingVenue, setEditingVenue] = useState<VenueRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VenueRow | null>(null);
  const [resModal, setResModal] = useState(false);
  const [editingRes, setEditingRes] = useState<ReservationRow | null>(null);
  const [deleteResTarget, setDeleteResTarget] = useState<ReservationRow | null>(null);
  const [maintModal, setMaintModal] = useState(false);
  const [editingMaint, setEditingMaint] = useState<MaintenanceRow | null>(null);
  const [deleteMaintTarget, setDeleteMaintTarget] = useState<MaintenanceRow | null>(null);

  const [vForm, setVForm] = useState({
    name: '',
    venue_type: 'Gymnasium / Court',
    surface_type: 'Hardwood',
    location: '',
    capacity: '400',
    status: 'available',
    facilities_notes: '',
  });
  const [rForm, setRForm] = useState({
    venue_id: '',
    title: '',
    purpose: 'Practice',
    team_id: '',
    start_time: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
    end_time: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 3600000).toISOString()),
  });
  const [mForm, setMForm] = useState({
    venue_id: '',
    title: '',
    description: '',
    scheduled_start: toDatetimeLocalValue(new Date(Date.now() + 86400000).toISOString()),
    scheduled_end: toDatetimeLocalValue(new Date(Date.now() + 86400000 + 7200000).toISOString()),
    status: 'scheduled',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['facilities'],
    queryFn: () =>
      api.get<{ venues: VenueRow[]; reservations: ReservationRow[]; maintenance: MaintenanceRow[] }>('/api/facilities'),
  });
  const { data: teams = [] } = useQuery({
    queryKey: ['teams'],
    queryFn: () => api.get<Team[]>('/api/teams'),
    enabled: canReserve,
  });

  const venues = data?.venues || [];
  const reservations = data?.reservations || [];
  const maintenance = data?.maintenance || [];

  const saveVenue = useMutation({
    mutationFn: () => {
      const payload = { ...vForm, capacity: Number(vForm.capacity || 0) };
      if (editingVenue) return api.patch(`/api/facilities/${editingVenue.id}`, payload);
      return api.post('/api/facilities', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify(editingVenue ? 'Facility updated' : 'Facility registered');
      setVenueModal(false);
    },
    onError: (err) => notify('Error', err instanceof Error ? err.message : 'Unable to save facility', 'error'),
  });

  const saveRes = useMutation({
    mutationFn: () => {
      const payload = {
        ...rForm,
        team_id: rForm.team_id || null,
        start_time: new Date(rForm.start_time).toISOString(),
        end_time: new Date(rForm.end_time).toISOString(),
      };
      if (editingRes) return api.patch(`/api/facilities/reservations/${editingRes.id}`, payload);
      return api.post('/api/facilities/reservations', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify(editingRes ? 'Reservation updated' : 'Facility reserved without conflicts');
      setResModal(false);
      setEditingRes(null);
    },
    onError: (err) => notify('Reservation Conflict', err instanceof Error ? err.message : 'Double booking blocked', 'error'),
  });

  const deleteRes = useMutation({
    mutationFn: (id: string) => api.delete(`/api/facilities/reservations/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify('Reservation deleted');
      setDeleteResTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const updateResStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/api/facilities/reservations/${id}`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify('Reservation status updated');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Permission denied', 'error'),
  });

  const saveMaint = useMutation({
    mutationFn: () => {
      const payload = {
        ...mForm,
        scheduled_start: new Date(mForm.scheduled_start).toISOString(),
        scheduled_end: new Date(mForm.scheduled_end).toISOString(),
      };
      if (editingMaint) return api.patch(`/api/facilities/maintenance/${editingMaint.id}`, payload);
      return api.post('/api/facilities/maintenance', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify(editingMaint ? 'Maintenance updated' : 'Maintenance window logged');
      setMaintModal(false);
      setEditingMaint(null);
    },
    onError: (err) => notify('Maintenance error', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const deleteMaint = useMutation({
    mutationFn: (id: string) => api.delete(`/api/facilities/maintenance/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify('Maintenance window deleted');
      setDeleteMaintTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const updateMaintStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/api/facilities/maintenance/${id}`, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify('Maintenance status updated');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const archiveVenue = useMutation({
    mutationFn: (id: string) => api.delete(`/api/facilities/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['facilities'] });
      notify(isSuperAdmin ? 'Venue deleted' : 'Venue archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Unable to delete venue', 'error'),
  });

  const venueCols: ColumnDef<VenueRow>[] = [
    {
      key: 'name',
      header: 'Venue / Court / Field',
      sortable: true,
      render: (v) => (
        <div>
          <p className="font-bold text-navy">{v.name}</p>
          <p className="text-xs text-slate-500">{v.location}</p>
        </div>
      ),
    },
    { key: 'venue_type', header: 'Type & Surface', render: (v) => <span className="text-xs">{v.venue_type} · {v.surface_type}</span> },
    { key: 'capacity', header: 'Capacity', sortable: true, render: (v) => <span>{v.capacity} seats</span> },
    { key: 'status', header: 'Availability', render: (v) => <Badge variant={statusVariant(v.status)}>{v.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (v) =>
        canManageVenues ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingVenue(v);
                setVForm({
                  name: v.name,
                  venue_type: v.venue_type,
                  surface_type: v.surface_type || 'Hardwood',
                  location: v.location,
                  capacity: String(v.capacity || 0),
                  status: v.status,
                  facilities_notes: v.facilities_notes || '',
                });
                setVenueModal(true);
              }}
              aria-label={`Edit ${v.name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(v)} aria-label={`Archive ${v.name}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          </div>
        ) : null,
    },
  ];

  const resCols: ColumnDef<ReservationRow>[] = [
    { key: 'title', header: 'Reservation', render: (r) => <span className="font-bold text-navy">{r.title}</span> },
    { key: 'venues', header: 'Facility', render: (r) => <span>{r.venues?.name || 'Venue'}</span> },
    { key: 'purpose', header: 'Purpose', render: (r) => <span>{r.purpose}</span> },
    { key: 'start_time', header: 'Window', render: (r) => <span className="text-xs">{formatDateTime(r.start_time)}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge variant={statusVariant(r.status)}>{r.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1">
          {canReserve && r.status !== 'cancelled' && r.status !== 'completed' ? (
            <>
              <Button size="sm" variant="outline" onClick={() => updateResStatus.mutate({ id: r.id, status: 'completed' })}>
                <Check className="h-3.5 w-3.5" /> Complete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => updateResStatus.mutate({ id: r.id, status: 'cancelled' })}>
                <X className="h-3.5 w-3.5 text-red-600" /> Cancel
              </Button>
            </>
          ) : null}
          {canReserve ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingRes(r);
                setRForm({
                  venue_id: r.venue_id,
                  title: r.title,
                  purpose: r.purpose || 'Practice',
                  team_id: r.team_id || '',
                  start_time: toDatetimeLocalValue(r.start_time),
                  end_time: toDatetimeLocalValue(r.end_time),
                });
                setResModal(true);
              }}
              aria-label={`Edit ${r.title}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
          ) : null}
          {canManageVenues ? (
            <Button variant="ghost" size="icon" onClick={() => setDeleteResTarget(r)} aria-label={`Delete ${r.title}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const maintCols: ColumnDef<MaintenanceRow>[] = [
    { key: 'title', header: 'Maintenance Task', render: (m) => <span className="font-bold text-navy">{m.title}</span> },
    { key: 'venues', header: 'Facility', render: (m) => <span>{m.venues?.name || 'Venue'}</span> },
    { key: 'scheduled_start', header: 'Start', render: (m) => <span className="text-xs">{formatDateTime(m.scheduled_start)}</span> },
    { key: 'status', header: 'Status', render: (m) => <Badge variant={statusVariant(m.status)}>{m.status}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (m) => (
        <div className="flex flex-wrap items-center gap-1">
          {canManageMaint && m.status !== 'completed' && m.status !== 'cancelled' ? (
            <>
              {m.status === 'scheduled' ? (
                <Button size="sm" variant="outline" onClick={() => updateMaintStatus.mutate({ id: m.id, status: 'in_progress' })}>
                  Start
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" onClick={() => updateMaintStatus.mutate({ id: m.id, status: 'completed' })}>
                Mark Complete
              </Button>
            </>
          ) : null}
          {canManageMaint ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditingMaint(m);
                setMForm({
                  venue_id: m.venue_id,
                  title: m.title,
                  description: m.description || '',
                  scheduled_start: toDatetimeLocalValue(m.scheduled_start),
                  scheduled_end: toDatetimeLocalValue(m.scheduled_end),
                  status: m.status,
                });
                setMaintModal(true);
              }}
              aria-label={`Edit ${m.title}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
          ) : null}
          {canManageVenues ? (
            <Button variant="ghost" size="icon" onClick={() => setDeleteMaintTarget(m)} aria-label={`Delete ${m.title}`}>
              <Trash2 className="h-4 w-4 text-red-600" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sports Facility Management"
        description="Manage courts & fields, double-booking-protected reservations, and maintenance windows"
        actions={
          <div className="flex flex-wrap gap-2">
            {canManageMaint ? (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingMaint(null);
                  setMForm((f) => ({ ...f, venue_id: venues[0]?.id || '', title: '', description: '', status: 'scheduled' }));
                  setMaintModal(true);
                }}
              >
                <Wrench className="h-4 w-4" />
                Log Maintenance
              </Button>
            ) : null}
            {canReserve ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingRes(null);
                  setRForm((f) => ({ ...f, venue_id: venues[0]?.id || '', title: '', team_id: '' }));
                  setResModal(true);
                }}
              >
                <CalendarPlus className="h-4 w-4" />
                Reserve Venue
              </Button>
            ) : null}
            {canManageVenues ? (
              <Button
                variant="primary"
                onClick={() => {
                  setEditingVenue(null);
                  setVForm({
                    name: '',
                    venue_type: 'Gymnasium / Court',
                    surface_type: 'Hardwood',
                    location: '',
                    capacity: '400',
                    status: 'available',
                    facilities_notes: '',
                  });
                  setVenueModal(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Facility
              </Button>
            ) : null}
          </div>
        }
      />

      <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
        {[
          { key: 'venues', label: 'Venues & Courts', icon: Building2 },
          { key: 'reservations', label: 'Reservations', icon: CalendarPlus },
          { key: 'maintenance', label: 'Maintenance', icon: Wrench },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => setTab(item.key as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
                tab === item.key ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'venues' ? <DataTable caption="Sports venues" rows={venues} columns={venueCols} rowKey={(v) => v.id} loading={isLoading} /> : null}
      {tab === 'reservations' ? <DataTable caption="Facility reservations" rows={reservations} columns={resCols} rowKey={(r) => r.id} loading={isLoading} /> : null}
      {tab === 'maintenance' ? <DataTable caption="Facility maintenance" rows={maintenance} columns={maintCols} rowKey={(m) => m.id} loading={isLoading} /> : null}

      <ModalDialog open={venueModal} onOpenChange={setVenueModal} title={editingVenue ? 'Edit Facility' : 'Register Facility'}>
        <form onSubmit={(e) => { e.preventDefault(); saveVenue.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="vn-name" label="Facility Name" required>
              <Input id="vn-name" required value={vForm.name} onChange={(e) => setVForm({ ...vForm, name: e.target.value })} />
            </FormField>
            <FormField id="vn-loc" label="Location / Campus Wing" required>
              <Input id="vn-loc" required value={vForm.location} onChange={(e) => setVForm({ ...vForm, location: e.target.value })} />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="vn-type" label="Facility Type">
              <Input id="vn-type" value={vForm.venue_type} onChange={(e) => setVForm({ ...vForm, venue_type: e.target.value })} />
            </FormField>
            <FormField id="vn-cap" label="Spectator Capacity">
              <Input id="vn-cap" type="number" value={vForm.capacity} onChange={(e) => setVForm({ ...vForm, capacity: e.target.value })} />
            </FormField>
            <FormField id="vn-stat" label="Status">
              <Select id="vn-stat" value={vForm.status} onChange={(e) => setVForm({ ...vForm, status: e.target.value })}>
                <option value="available">Available</option>
                <option value="maintenance">Maintenance</option>
                <option value="reserved">Reserved</option>
              </Select>
            </FormField>
          </div>
          <FormField id="vn-notes" label="Notes">
            <Textarea id="vn-notes" value={vForm.facilities_notes} onChange={(e) => setVForm({ ...vForm, facilities_notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setVenueModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveVenue.isPending}>Save Facility</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={resModal}
        onOpenChange={(v) => {
          setResModal(v);
          if (!v) setEditingRes(null);
        }}
        title={editingRes ? 'Edit Facility Reservation' : 'Reserve Sports Facility'}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveRes.mutate(); }} className="space-y-4">
          <FormField id="rs-ven" label="Facility" required>
            <Select id="rs-ven" required value={rForm.venue_id} onChange={(e) => setRForm({ ...rForm, venue_id: e.target.value })}>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </FormField>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="rs-tit" label="Reservation Title" required>
              <Input id="rs-tit" required value={rForm.title} onChange={(e) => setRForm({ ...rForm, title: e.target.value })} />
            </FormField>
            <FormField id="rs-tm" label="Team (Optional)">
              <Select id="rs-tm" value={rForm.team_id} onChange={(e) => setRForm({ ...rForm, team_id: e.target.value })}>
                <option value="">General Event</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="rs-st" label="Start Time" required>
              <Input id="rs-st" type="datetime-local" required value={rForm.start_time} onChange={(e) => setRForm({ ...rForm, start_time: e.target.value })} />
            </FormField>
            <FormField id="rs-et" label="End Time" required>
              <Input id="rs-et" type="datetime-local" required value={rForm.end_time} onChange={(e) => setRForm({ ...rForm, end_time: e.target.value })} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setResModal(false)}>Cancel</Button>
            <Button type="submit" variant="secondary" disabled={saveRes.isPending}>
              {editingRes ? 'Save Reservation' : 'Confirm Reservation'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={maintModal}
        onOpenChange={(v) => {
          setMaintModal(v);
          if (!v) setEditingMaint(null);
        }}
        title={editingMaint ? 'Edit Facility Maintenance' : 'Schedule Facility Maintenance'}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveMaint.mutate(); }} className="space-y-4">
          <FormField id="mn-ven" label="Facility" required>
            <Select id="mn-ven" required value={mForm.venue_id} onChange={(e) => setMForm({ ...mForm, venue_id: e.target.value })}>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </FormField>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="mn-tit" label="Maintenance Title" required>
              <Input id="mn-tit" required value={mForm.title} onChange={(e) => setMForm({ ...mForm, title: e.target.value })} placeholder="Court Floor Refinishing" />
            </FormField>
            <FormField id="mn-st-sel" label="Status">
              <Select id="mn-st-sel" value={mForm.status} onChange={(e) => setMForm({ ...mForm, status: e.target.value })}>
                <option value="scheduled">Scheduled</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="mn-st" label="Start" required>
              <Input id="mn-st" type="datetime-local" required value={mForm.scheduled_start} onChange={(e) => setMForm({ ...mForm, scheduled_start: e.target.value })} />
            </FormField>
            <FormField id="mn-et" label="End" required>
              <Input id="mn-et" type="datetime-local" required value={mForm.scheduled_end} onChange={(e) => setMForm({ ...mForm, scheduled_end: e.target.value })} />
            </FormField>
          </div>
          <FormField id="mn-desc" label="Description">
            <Textarea id="mn-desc" value={mForm.description} onChange={(e) => setMForm({ ...mForm, description: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMaintModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveMaint.isPending}>
              {editingMaint ? 'Save Changes' : 'Save Maintenance'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={isSuperAdmin ? 'Delete Facility' : 'Archive Facility'}
        message={`${isSuperAdmin ? 'Delete' : 'Archive'} venue "${deleteTarget?.name}"?`}
        confirmLabel={isSuperAdmin ? 'Delete Facility' : 'Archive Facility'}
        loading={archiveVenue.isPending}
        onConfirm={() => {
          if (deleteTarget) archiveVenue.mutate(deleteTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteResTarget)}
        onOpenChange={(v) => !v && setDeleteResTarget(null)}
        title="Delete Reservation"
        message={`Permanently delete reservation "${deleteResTarget?.title}"?`}
        confirmLabel="Delete Reservation"
        loading={deleteRes.isPending}
        onConfirm={() => {
          if (deleteResTarget) deleteRes.mutate(deleteResTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteMaintTarget)}
        onOpenChange={(v) => !v && setDeleteMaintTarget(null)}
        title="Delete Maintenance Record"
        message={`Permanently delete maintenance log "${deleteMaintTarget?.title}"?`}
        confirmLabel="Delete Maintenance"
        loading={deleteMaint.isPending}
        onConfirm={() => {
          if (deleteMaintTarget) deleteMaint.mutate(deleteMaintTarget.id);
        }}
      />
    </div>
  );
}
