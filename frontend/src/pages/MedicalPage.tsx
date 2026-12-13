import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, HeartPulse, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly } from '@/lib/utils';
import type { Athlete } from '@/types';

interface InjuryRow {
  id: string;
  athlete_id: string;
  injury_date: string;
  injury_type: string;
  body_part: string | null;
  severity: string;
  description: string;
  treatment_notes: string | null;
  status: string;
  athletes?: { full_name: string; student_id_number: string | null } | null;
}

interface ClearanceRow {
  id: string;
  athlete_id: string;
  injury_record_id?: string | null;
  assessment_date: string;
  return_to_play_status: string;
  valid_until: string | null;
  physician_notes: string | null;
  athletes?: { full_name: string; student_id_number: string | null } | null;
}

export function MedicalPage() {
  const { notify } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'injuries' | 'clearances'>('injuries');
  const [injModal, setInjModal] = useState(false);
  const [editingInjury, setEditingInjury] = useState<InjuryRow | null>(null);
  const [deleteInjuryTarget, setDeleteInjuryTarget] = useState<InjuryRow | null>(null);
  const [clrModal, setClrModal] = useState(false);
  const [editingClearance, setEditingClearance] = useState<ClearanceRow | null>(null);
  const [deleteClearanceTarget, setDeleteClearanceTarget] = useState<ClearanceRow | null>(null);

  const [injForm, setInjForm] = useState({
    athlete_id: '',
    injury_date: new Date().toISOString().slice(0, 10),
    injury_type: '',
    body_part: '',
    severity: 'moderate',
    description: '',
    treatment_notes: '',
    status: 'active_injury',
  });

  const [clrForm, setClrForm] = useState({
    athlete_id: '',
    injury_record_id: '',
    assessment_date: new Date().toISOString().slice(0, 10),
    return_to_play_status: 'cleared',
    valid_until: '',
    physician_notes: '',
  });

  const { data: injuries = [], isLoading: loadingInj } = useQuery({
    queryKey: ['medical-injuries'],
    queryFn: () => api.get<InjuryRow[]>('/api/medical/injuries'),
  });
  const { data: clearances = [], isLoading: loadingClr } = useQuery({
    queryKey: ['medical-clearances'],
    queryFn: () => api.get<ClearanceRow[]>('/api/medical/clearances'),
  });
  const { data: athletes = [] } = useQuery({ queryKey: ['athletes'], queryFn: () => api.get<Athlete[]>('/api/athletes') });

  const saveInjury = useMutation({
    mutationFn: () => {
      if (editingInjury) return api.patch(`/api/medical/injuries/${editingInjury.id}`, injForm);
      return api.post('/api/medical/injuries', injForm);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medical-injuries'] });
      qc.invalidateQueries({ queryKey: ['athletes'] });
      notify(editingInjury ? 'Injury record updated' : 'Confidential injury record saved');
      setInjModal(false);
    },
    onError: (err) => notify('Save failed', err instanceof Error ? err.message : 'Unable to log injury', 'error'),
  });

  const deleteInjury = useMutation({
    mutationFn: (id: string) => api.delete(`/api/medical/injuries/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medical-injuries'] });
      notify('Injury record deleted');
      setDeleteInjuryTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const saveClearance = useMutation({
    mutationFn: () => {
      const payload = {
        ...clrForm,
        injury_record_id: clrForm.injury_record_id || null,
        valid_until: clrForm.valid_until || null,
      };
      if (editingClearance) return api.patch(`/api/medical/clearances/${editingClearance.id}`, payload);
      return api.post('/api/medical/clearances', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medical-clearances'] });
      qc.invalidateQueries({ queryKey: ['medical-injuries'] });
      qc.invalidateQueries({ queryKey: ['athletes'] });
      notify(editingClearance ? 'Medical clearance updated' : 'Return-to-play clearance issued');
      setClrModal(false);
      setEditingClearance(null);
    },
    onError: (err) => notify('Clearance failed', err instanceof Error ? err.message : 'Unable to save assessment', 'error'),
  });

  const deleteClearance = useMutation({
    mutationFn: (id: string) => api.delete(`/api/medical/clearances/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medical-clearances'] });
      notify('Clearance assessment deleted');
      setDeleteClearanceTarget(null);
    },
    onError: (err) => notify('Delete failed', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const injCols: ColumnDef<InjuryRow>[] = [
    {
      key: 'athletes',
      header: 'Athlete',
      render: (r) => (
        <div>
          <p className="font-bold text-navy">{r.athletes?.full_name || 'Athlete'}</p>
          <p className="text-xs text-slate-500">{r.athletes?.student_id_number || '—'}</p>
        </div>
      ),
    },
    {
      key: 'injury_type',
      header: 'Diagnosis / Body Part',
      render: (r) => (
        <div>
          <p className="font-semibold text-slate-800">{r.injury_type}</p>
          <p className="text-xs text-slate-500">{r.body_part || 'General'}</p>
        </div>
      ),
    },
    { key: 'severity', header: 'Severity', render: (r) => <Badge variant={statusVariant(r.severity === 'severe' || r.severity === 'critical' ? 'injured' : 'warning')}>{r.severity}</Badge> },
    { key: 'injury_date', header: 'Injury Date', render: (r) => <span className="text-xs">{formatDateOnly(r.injury_date)}</span> },
    { key: 'status', header: 'Recovery Status', render: (r) => <Badge variant={statusVariant(r.status)}>{r.status.replace('_', ' ')}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setEditingInjury(r);
              setInjForm({
                athlete_id: r.athlete_id,
                injury_date: r.injury_date,
                injury_type: r.injury_type,
                body_part: r.body_part || '',
                severity: r.severity,
                description: r.description,
                treatment_notes: r.treatment_notes || '',
                status: r.status,
              });
              setInjModal(true);
            }}
            aria-label={`Edit injury for ${r.athletes?.full_name || 'athlete'}`}
          >
            <Pencil className="h-4 w-4 text-sports" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDeleteInjuryTarget(r)}
            aria-label={`Delete injury for ${r.athletes?.full_name || 'athlete'}`}
          >
            <Trash2 className="h-4 w-4 text-red-600" />
          </Button>
        </div>
      ),
    },
  ];

  const clrCols: ColumnDef<ClearanceRow>[] = [
    { key: 'athletes', header: 'Athlete', render: (r) => <span className="font-bold text-navy">{r.athletes?.full_name || 'Athlete'}</span> },
    { key: 'assessment_date', header: 'Assessment Date', render: (r) => <span className="text-xs">{formatDateOnly(r.assessment_date)}</span> },
    {
      key: 'return_to_play_status',
      header: 'Return-to-Play Decision',
      render: (r) => <Badge variant={statusVariant(r.return_to_play_status)}>{r.return_to_play_status.replaceAll('_', ' ')}</Badge>,
    },
    { key: 'valid_until', header: 'Valid Until', render: (r) => <span className="text-xs">{formatDateOnly(r.valid_until)}</span> },
    { key: 'physician_notes', header: 'Clinical Notes', render: (r) => <span className="text-xs text-slate-600">{r.physician_notes || '—'}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setEditingClearance(r);
              setClrForm({
                athlete_id: r.athlete_id,
                injury_record_id: r.injury_record_id || '',
                assessment_date: r.assessment_date,
                return_to_play_status: r.return_to_play_status,
                valid_until: r.valid_until || '',
                physician_notes: r.physician_notes || '',
              });
              setClrModal(true);
            }}
            aria-label={`Edit clearance for ${r.athletes?.full_name || 'athlete'}`}
          >
            <Pencil className="h-4 w-4 text-sports" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDeleteClearanceTarget(r)}
            aria-label={`Delete clearance for ${r.athletes?.full_name || 'athlete'}`}
          >
            <Trash2 className="h-4 w-4 text-red-600" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Confidential Medical & Injury Records"
        description="Restricted via PostgreSQL RLS & server RBAC strictly to Medical Staff and Super Administrators"
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setEditingClearance(null);
                setClrForm({
                  athlete_id: athletes[0]?.id || '',
                  injury_record_id: '',
                  assessment_date: new Date().toISOString().slice(0, 10),
                  return_to_play_status: 'cleared',
                  valid_until: '',
                  physician_notes: '',
                });
                setClrModal(true);
              }}
            >
              <FileCheck2 className="h-4 w-4" />
              Issue Clearance
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setEditingInjury(null);
                setInjForm({
                  athlete_id: athletes[0]?.id || '',
                  injury_date: new Date().toISOString().slice(0, 10),
                  injury_type: '',
                  body_part: '',
                  severity: 'moderate',
                  description: '',
                  treatment_notes: '',
                  status: 'active_injury',
                });
                setInjModal(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Record Injury
            </Button>
          </div>
        }
      />

      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex items-center gap-3 text-xs text-amber-900 font-medium">
        <Shield className="h-4 w-4 text-amber-600 shrink-0" />
        <span>
          HIPAA / Student Privacy Protection: Private injury logs and physician assessments on this module are never exposed on public dashboards or general reports.
        </span>
      </div>

      <div role="tablist" className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'injuries'}
          onClick={() => setTab('injuries')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'injuries' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <HeartPulse className="h-4 w-4" />
          Injury Registry ({injuries.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'clearances'}
          onClick={() => setTab('clearances')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold ${
            tab === 'clearances' ? 'bg-navy text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <FileCheck2 className="h-4 w-4" />
          Return-to-Play Clearances ({clearances.length})
        </button>
      </div>

      {tab === 'injuries' ? (
        <DataTable caption="Confidential injuries" rows={injuries} columns={injCols} rowKey={(i) => i.id} loading={loadingInj} />
      ) : (
        <DataTable caption="Medical clearances" rows={clearances} columns={clrCols} rowKey={(c) => c.id} loading={loadingClr} />
      )}

      <ModalDialog open={injModal} onOpenChange={setInjModal} title={editingInjury ? 'Update Injury & Recovery Record' : 'Log Athlete Injury Record'}>
        <form onSubmit={(e) => { e.preventDefault(); saveInjury.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="inj-ath" label="Student-Athlete" required>
              <Select id="inj-ath" required disabled={Boolean(editingInjury)} value={injForm.athlete_id} onChange={(e) => setInjForm({ ...injForm, athlete_id: e.target.value })}>
                {athletes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="inj-date" label="Injury Date" required>
              <Input id="inj-date" type="date" required value={injForm.injury_date} onChange={(e) => setInjForm({ ...injForm, injury_date: e.target.value })} />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-4 gap-3">
            <FormField id="inj-type" label="Injury Type" required>
              <Input id="inj-type" required value={injForm.injury_type} onChange={(e) => setInjForm({ ...injForm, injury_type: e.target.value })} placeholder="Ankle Sprain" />
            </FormField>
            <FormField id="inj-body" label="Body Part">
              <Input id="inj-body" value={injForm.body_part} onChange={(e) => setInjForm({ ...injForm, body_part: e.target.value })} placeholder="Right Ankle" />
            </FormField>
            <FormField id="inj-sev" label="Severity">
              <Select id="inj-sev" value={injForm.severity} onChange={(e) => setInjForm({ ...injForm, severity: e.target.value })}>
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
                <option value="critical">Critical</option>
              </Select>
            </FormField>
            <FormField id="inj-stat" label="Recovery Status">
              <Select id="inj-stat" value={injForm.status} onChange={(e) => setInjForm({ ...injForm, status: e.target.value })}>
                <option value="active_injury">Active Injury</option>
                <option value="rehabilitating">Rehabilitating</option>
                <option value="recovered">Recovered</option>
              </Select>
            </FormField>
          </div>
          <FormField id="inj-desc" label="Clinical Description" required>
            <Textarea id="inj-desc" required value={injForm.description} onChange={(e) => setInjForm({ ...injForm, description: e.target.value })} />
          </FormField>
          <FormField id="inj-trt" label="Treatment Plan / Follow-up Notes">
            <Textarea id="inj-trt" value={injForm.treatment_notes} onChange={(e) => setInjForm({ ...injForm, treatment_notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setInjModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveInjury.isPending}>Save Injury Record</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={clrModal}
        onOpenChange={(v) => {
          setClrModal(v);
          if (!v) setEditingClearance(null);
        }}
        title={editingClearance ? 'Edit Medical Clearance Assessment' : 'Medical Clearance Assessment'}
      >
        <form onSubmit={(e) => { e.preventDefault(); saveClearance.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="clr-ath" label="Student-Athlete" required>
              <Select id="clr-ath" required disabled={Boolean(editingClearance)} value={clrForm.athlete_id} onChange={(e) => setClrForm({ ...clrForm, athlete_id: e.target.value })}>
                {athletes.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
              </Select>
            </FormField>
            <FormField id="clr-rtp" label="Return-to-Play Status" required>
              <Select id="clr-rtp" value={clrForm.return_to_play_status} onChange={(e) => setClrForm({ ...clrForm, return_to_play_status: e.target.value })}>
                <option value="cleared">Cleared to Play</option>
                <option value="restricted">Restricted Training Only</option>
                <option value="not_cleared">Not Cleared (Unfit)</option>
                <option value="pending_review">Pending Review</option>
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="clr-inj" label="Linked Injury (Optional)">
              <Select id="clr-inj" value={clrForm.injury_record_id} onChange={(e) => setClrForm({ ...clrForm, injury_record_id: e.target.value })}>
                <option value="">Routine Assessment</option>
                {injuries
                  .filter((inj) => inj.athlete_id === clrForm.athlete_id)
                  .map((inj) => (
                    <option key={inj.id} value={inj.id}>
                      {inj.injury_type} ({formatDateOnly(inj.injury_date)})
                    </option>
                  ))}
              </Select>
            </FormField>
            <FormField id="clr-adate" label="Assessment Date" required>
              <Input id="clr-adate" type="date" required value={clrForm.assessment_date} onChange={(e) => setClrForm({ ...clrForm, assessment_date: e.target.value })} />
            </FormField>
            <FormField id="clr-vdate" label="Valid Until (Optional)">
              <Input id="clr-vdate" type="date" value={clrForm.valid_until} onChange={(e) => setClrForm({ ...clrForm, valid_until: e.target.value })} />
            </FormField>
          </div>
          <FormField id="clr-notes" label="Physician Assessment Notes">
            <Textarea id="clr-notes" value={clrForm.physician_notes} onChange={(e) => setClrForm({ ...clrForm, physician_notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setClrModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveClearance.isPending}>Save Clearance</Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteInjuryTarget)}
        onOpenChange={(v) => !v && setDeleteInjuryTarget(null)}
        title="Delete Injury Record"
        message={`Permanently delete confidential injury entry (${deleteInjuryTarget?.injury_type})?`}
        confirmLabel="Delete Record"
        loading={deleteInjury.isPending}
        onConfirm={() => {
          if (deleteInjuryTarget) deleteInjury.mutate(deleteInjuryTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteClearanceTarget)}
        onOpenChange={(v) => !v && setDeleteClearanceTarget(null)}
        title="Delete Clearance Record"
        message={`Permanently delete medical clearance assessment for ${deleteClearanceTarget?.athletes?.full_name || 'athlete'}?`}
        confirmLabel="Delete Clearance"
        loading={deleteClearance.isPending}
        onConfirm={() => {
          if (deleteClearanceTarget) deleteClearance.mutate(deleteClearanceTarget.id);
        }}
      />
    </div>
  );
}
