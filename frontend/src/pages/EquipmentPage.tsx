import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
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
import { formatDateTime } from '@/lib/utils';
import type { Coach, Team } from '@/types';

interface EquipmentItem {
  id: string;
  name: string;
  category: string;
  total_quantity: number;
  available_quantity: number;
  damaged_quantity: number;
  missing_quantity: number;
  condition: string;
  serial_prefix: string | null;
  notes: string | null;
  status: string;
}

interface EquipmentTx {
  id: string;
  equipment_id: string;
  transaction_type: string;
  quantity: number;
  borrower_name: string | null;
  condition_notes: string | null;
  created_at: string;
  teams?: { name: string } | null;
  coaches?: { full_name: string } | null;
}

export function EquipmentPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canManage = hasRole('super_admin', 'equipment_manager', 'sports_coordinator');

  const [itemModal, setItemModal] = useState(false);
  const [editing, setEditing] = useState<EquipmentItem | null>(null);
  const [catModal, setCatModal] = useState(false);
  const [editingCat, setEditingCat] = useState<{ id: string; name: string; description?: string | null } | null>(null);
  const [deleteCatTarget, setDeleteCatTarget] = useState<{ id: string; name: string } | null>(null);
  const [catForm, setCatForm] = useState({ name: '', description: '' });
  const [txItem, setTxItem] = useState<EquipmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EquipmentItem | null>(null);
  const isSuperAdmin = hasRole('super_admin');

  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'Game Balls',
    total_quantity: '10',
    condition: 'good',
    serial_prefix: '',
    notes: '',
  });
  const [txForm, setTxForm] = useState({
    transaction_type: 'borrow',
    quantity: '1',
    borrower_name: '',
    team_id: '',
    coach_id: '',
    expected_return_date: '',
    condition_notes: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['equipment'],
    queryFn: () => api.get<{ items: EquipmentItem[]; transactions: EquipmentTx[] }>('/api/equipment'),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['equipment-categories'],
    queryFn: () => api.get<Array<{ id: string; name: string; description?: string | null }>>('/api/equipment/categories'),
  });
  const { data: teams = [] } = useQuery({ queryKey: ['teams'], queryFn: () => api.get<Team[]>('/api/teams') });
  const { data: coaches = [] } = useQuery({
    queryKey: ['coaches'],
    queryFn: () => api.get<Coach[]>('/api/coaches'),
    enabled: hasRole('super_admin', 'sports_coordinator', 'coach'),
  });

  const saveItem = useMutation({
    mutationFn: () => {
      const payload = {
        ...itemForm,
        total_quantity: Number(itemForm.total_quantity),
        serial_prefix: itemForm.serial_prefix || null,
        notes: itemForm.notes || null,
      };
      if (editing) return api.patch(`/api/equipment/${editing.id}`, payload);
      return api.post('/api/equipment', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(editing ? 'Equipment item updated' : 'Equipment added to inventory');
      setItemModal(false);
    },
    onError: (err) => notify('Error', err instanceof Error ? err.message : 'Unable to save equipment', 'error'),
  });

  const saveCategory = useMutation({
    mutationFn: () => {
      if (editingCat) return api.patch(`/api/equipment/categories/${editingCat.id}`, catForm);
      return api.post('/api/equipment/categories', catForm);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment-categories'] });
      notify(editingCat ? 'Equipment category updated' : 'Equipment category added');
      setCatModal(false);
      setEditingCat(null);
      setCatForm({ name: '', description: '' });
    },
    onError: (err) => notify('Category error', err instanceof Error ? err.message : 'Unable to save category', 'error'),
  });

  const deleteCategory = useMutation({
    mutationFn: (id: string) => api.delete(`/api/equipment/categories/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment-categories'] });
      notify('Equipment category deleted');
      setDeleteCatTarget(null);
    },
    onError: (err) => notify('Delete blocked', err instanceof Error ? err.message : 'Unable to delete category', 'error'),
  });

  const recordTx = useMutation({
    mutationFn: () =>
      api.post(`/api/equipment/${txItem?.id}/transactions`, {
        ...txForm,
        quantity: Number(txForm.quantity),
        team_id: txForm.team_id || null,
        coach_id: txForm.coach_id || null,
        expected_return_date: txForm.expected_return_date || null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify('Stock transaction recorded');
      setTxItem(null);
    },
    onError: (err) => notify('Stock error', err instanceof Error ? err.message : 'Invalid quantity', 'error'),
  });

  const archiveItem = useMutation({
    mutationFn: (id: string) => api.delete(`/api/equipment/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      notify(isSuperAdmin ? 'Equipment removed cleanly' : 'Equipment item archived');
      setDeleteTarget(null);
    },
    onError: (err) => notify('Delete / Archive note', err instanceof Error ? err.message : 'Failed', 'error'),
  });

  const items = data?.items || [];
  const txs = data?.transactions || [];

  const cols: ColumnDef<EquipmentItem>[] = [
    {
      key: 'name',
      header: 'Equipment Item',
      sortable: true,
      render: (e) => (
        <div>
          <p className="font-bold text-navy">{e.name}</p>
          <p className="text-xs text-slate-500">{e.category}</p>
        </div>
      ),
    },
    { key: 'total_quantity', header: 'Total', sortable: true, render: (e) => <span className="font-semibold">{e.total_quantity}</span> },
    {
      key: 'available_quantity',
      header: 'Available',
      sortable: true,
      render: (e) => <span className="font-extrabold text-emerald-700">{e.available_quantity}</span>,
    },
    {
      key: 'damaged_quantity',
      header: 'Damaged / Missing',
      render: (e) => (
        <span className="text-xs font-semibold text-red-600">
          {e.damaged_quantity || 0} dmg · {e.missing_quantity || 0} mis
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Stock Status',
      sortable: true,
      render: (e) => <Badge variant={statusVariant(e.status)}>{e.status.replace('_', ' ')}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (e) =>
        canManage ? (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setTxItem(e);
                setTxForm({
                  transaction_type: 'borrow',
                  quantity: '1',
                  borrower_name: '',
                  team_id: '',
                  coach_id: '',
                  expected_return_date: '',
                  condition_notes: '',
                });
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Transaction
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(e);
                setItemForm({
                  name: e.name,
                  category: e.category,
                  total_quantity: String(e.total_quantity),
                  condition: e.condition || 'good',
                  serial_prefix: e.serial_prefix || '',
                  notes: e.notes || '',
                });
                setItemModal(true);
              }}
              aria-label={`Edit ${e.name}`}
            >
              <Pencil className="h-4 w-4 text-sports" />
            </Button>
            {hasRole('super_admin', 'equipment_manager') ? (
              <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(e)} aria-label={`Archive ${e.name}`}>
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
        title="Equipment & Inventory Management"
        description="Track equipment stock via immutable ledger transactions (borrow, return, damaged, missing, repair, restock)"
        actions={
          canManage ? (
            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setEditingCat(null);
                  setCatForm({ name: '', description: '' });
                  setCatModal(true);
                }}
              >
                <Tag className="h-4 w-4" />
                Add Category
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setEditing(null);
                  setItemForm({
                    name: '',
                    category: categories[0]?.name || 'Game Balls',
                    total_quantity: '10',
                    condition: 'good',
                    serial_prefix: '',
                    notes: '',
                  });
                  setItemModal(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Register Equipment
              </Button>
            </div>
          ) : null
        }
      />

      <DataTable caption="Sports equipment inventory" rows={items} columns={cols} rowKey={(i) => i.id} loading={isLoading} />

      <Card>
        <CardHeader>
          <CardTitle>Equipment Categories ({categories.length})</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {categories.length === 0 ? (
            <p className="text-xs text-slate-500">No categories yet.</p>
          ) : (
            categories.map((c) => (
              <div key={c.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <span className="font-semibold text-navy">{c.name}</span>
                {canManage ? (
                  <>
                    <button
                      type="button"
                      className="text-sports hover:opacity-80 ml-1"
                      aria-label={`Edit ${c.name}`}
                      onClick={() => {
                        setEditingCat(c);
                        setCatForm({ name: c.name, description: c.description || '' });
                        setCatModal(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {hasRole('super_admin', 'equipment_manager') ? (
                      <button
                        type="button"
                        className="text-red-600 hover:opacity-80"
                        aria-label={`Delete ${c.name}`}
                        onClick={() => setDeleteCatTarget(c)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Inventory Transactions</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
          {txs.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-4">No borrowing or repair transactions yet.</p>
          ) : (
            txs.map((t) => (
              <div key={t.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <Badge variant={statusVariant(t.transaction_type)}>{t.transaction_type.toUpperCase()}</Badge>
                  <span className="ml-2 font-bold text-navy">Qty: {t.quantity}</span>
                  <span className="ml-2 text-slate-500">
                    {t.borrower_name || t.teams?.name || t.coaches?.full_name || 'Inventory Staff'}
                  </span>
                </div>
                <span className="text-slate-400">{formatDateTime(t.created_at)}</span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <ModalDialog open={itemModal} onOpenChange={setItemModal} title={editing ? 'Edit Equipment Item' : 'Register Equipment Item'}>
        <form onSubmit={(e) => { e.preventDefault(); saveItem.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="eq-name" label="Item Name" required>
              <Input
                id="eq-name"
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="Molten Official Basketball"
              />
            </FormField>
            <FormField id="eq-cat" label="Category" required>
              <Select
                id="eq-cat"
                value={itemForm.category}
                onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
              >
                {categories.length > 0 ? (
                  categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))
                ) : (
                  <option value="Game Balls">Game Balls</option>
                )}
              </Select>
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField
              id="eq-qty"
              label="Total Quantity"
              required
              hint={editing ? 'Adjust quantities via Stock Transactions (Restock / Missing)' : undefined}
            >
              <Input
                id="eq-qty"
                type="number"
                min={0}
                required
                disabled={Boolean(editing)}
                value={itemForm.total_quantity}
                onChange={(e) => setItemForm({ ...itemForm, total_quantity: e.target.value })}
              />
            </FormField>
            <FormField id="eq-cond" label="Condition">
              <Select
                id="eq-cond"
                value={itemForm.condition}
                onChange={(e) => setItemForm({ ...itemForm, condition: e.target.value })}
              >
                <option value="new">New</option>
                <option value="good">Good</option>
                <option value="fair">Fair</option>
                <option value="damaged">Damaged</option>
                <option value="retired">Retired</option>
              </Select>
            </FormField>
          </div>
          <FormField id="eq-notes" label="Notes">
            <Textarea id="eq-notes" value={itemForm.notes} onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setItemModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saveItem.isPending}>
              {saveItem.isPending ? 'Saving...' : 'Save Equipment'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={catModal}
        onOpenChange={(v) => {
          setCatModal(v);
          if (!v) setEditingCat(null);
        }}
        title={editingCat ? 'Edit Equipment Category' : 'Add Equipment Category'}
        maxWidthClass="w-[92vw] max-w-md"
      >
        <form onSubmit={(e) => { e.preventDefault(); saveCategory.mutate(); }} className="space-y-4">
          <FormField id="cat-name" label="Category Name" required>
            <Input id="cat-name" required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} placeholder="e.g. Training Cones & Ladders" />
          </FormField>
          <FormField id="cat-desc" label="Description">
            <Textarea id="cat-desc" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCatModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveCategory.isPending}>
              {editingCat ? 'Save Category' : 'Add Category'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(txItem)}
        onOpenChange={(v) => !v && setTxItem(null)}
        title={`Stock Transaction — ${txItem?.name || ''}`}
        description={`Available: ${txItem?.available_quantity ?? 0} · Damaged: ${txItem?.damaged_quantity ?? 0}`}
      >
        <form onSubmit={(e) => { e.preventDefault(); recordTx.mutate(); }} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <FormField id="tx-type" label="Transaction Type" required>
              <Select
                id="tx-type"
                value={txForm.transaction_type}
                onChange={(e) => setTxForm({ ...txForm, transaction_type: e.target.value })}
              >
                <option value="borrow">Borrow / Check-Out</option>
                <option value="return">Return / Check-In</option>
                <option value="damage">Mark Damaged</option>
                <option value="missing">Mark Missing</option>
                <option value="repair">Complete Repair</option>
                <option value="restock">Restock (+Total)</option>
              </Select>
            </FormField>
            <FormField id="tx-qty" label="Quantity" required>
              <Input
                id="tx-qty"
                type="number"
                min={1}
                required
                value={txForm.quantity}
                onChange={(e) => setTxForm({ ...txForm, quantity: e.target.value })}
              />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="tx-borr" label="Borrower Name">
              <Input
                id="tx-borr"
                value={txForm.borrower_name}
                onChange={(e) => setTxForm({ ...txForm, borrower_name: e.target.value })}
              />
            </FormField>
            <FormField id="tx-tm" label="Team">
              <Select id="tx-tm" value={txForm.team_id} onChange={(e) => setTxForm({ ...txForm, team_id: e.target.value })}>
                <option value="">Optional Team</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="tx-ch" label="Coach">
              <Select id="tx-ch" value={txForm.coach_id} onChange={(e) => setTxForm({ ...txForm, coach_id: e.target.value })}>
                <option value="">Optional Coach</option>
                {coaches.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <FormField id="tx-notes" label="Condition Notes">
            <Textarea
              id="tx-notes"
              value={txForm.condition_notes}
              onChange={(e) => setTxForm({ ...txForm, condition_notes: e.target.value })}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTxItem(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={recordTx.isPending}>
              Record Transaction
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={isSuperAdmin ? 'Delete Equipment Item' : 'Archive Equipment Item'}
        message={`${isSuperAdmin ? 'Delete' : 'Archive'} "${deleteTarget?.name}"?`}
        confirmLabel={isSuperAdmin ? 'Delete Item' : 'Archive Item'}
        loading={archiveItem.isPending}
        onConfirm={() => {
          if (deleteTarget) archiveItem.mutate(deleteTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteCatTarget)}
        onOpenChange={(v) => !v && setDeleteCatTarget(null)}
        title="Delete Equipment Category"
        message={`Permanently delete category "${deleteCatTarget?.name}"?`}
        confirmLabel="Delete Category"
        loading={deleteCategory.isPending}
        onConfirm={() => {
          if (deleteCatTarget) deleteCategory.mutate(deleteCatTarget.id);
        }}
      />
    </div>
  );
}
