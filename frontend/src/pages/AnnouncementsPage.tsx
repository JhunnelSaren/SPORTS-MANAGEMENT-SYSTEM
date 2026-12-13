import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, ModalDialog } from '@/components/ui/dialog';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  category: 'general' | 'schedule' | 'alert';
  priority: 'normal' | 'important' | 'urgent';
  target_role: string;
  venue_name: string | null;
  is_pinned: boolean;
  published_at: string;
}

const EMPTY_ANN = {
  title: '',
  body: '',
  category: 'general',
  priority: 'normal',
  target_role: 'all',
  venue_name: '',
  is_pinned: false,
};

export function AnnouncementsPage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canPost = hasRole('super_admin', 'sports_coordinator');
  const isSuperAdmin = hasRole('super_admin');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AnnouncementRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnnouncementRow | null>(null);
  const [form, setForm] = useState(EMPTY_ANN);

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['announcements'],
    queryFn: () => api.get<AnnouncementRow[]>('/api/announcements'),
  });

  const saveAnnouncement = useMutation({
    mutationFn: () => {
      const payload = { ...form, venue_name: form.venue_name || null };
      if (editing) return api.patch(`/api/announcements/${editing.id}`, payload);
      return api.post('/api/announcements', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['announcements'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      notify(editing ? 'Announcement updated' : 'Announcement published', editing ? undefined : 'Targeted role notifications dispatched cleanly.');
      setModalOpen(false);
      setEditing(null);
      setForm(EMPTY_ANN);
    },
    onError: (err) => notify('Publish failed', err instanceof Error ? err.message : 'Unable to save', 'error'),
  });

  const togglePin = useMutation({
    mutationFn: (a: AnnouncementRow) => api.patch(`/api/announcements/${a.id}`, { is_pinned: !a.is_pinned }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements'] }),
  });

  const archive = useMutation({
    mutationFn: (id: string) => api.delete(`/api/announcements/${id}${isSuperAdmin ? '?permanent=true' : ''}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['announcements'] });
      notify(isSuperAdmin ? 'Announcement deleted permanently' : 'Announcement archived');
      setDeleteTarget(null);
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Announcements & Bulletins"
        description="Broadcast schedule updates, event alerts, and role-targeted notices with real-time delivery"
        actions={
          canPost ? (
            <Button
              variant="primary"
              onClick={() => {
                setEditing(null);
                setForm(EMPTY_ANN);
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Post Announcement
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <p className="text-sm text-slate-500">Loading announcements...</p>
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-500">
            No active announcements posted yet.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {items.map((a) => (
            <Card key={a.id} className={a.is_pinned ? 'border-accent/60 bg-amber-50/20' : ''}>
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    {a.is_pinned ? (
                      <Badge variant="warning">
                        <Pin className="h-3 w-3" /> Pinned
                      </Badge>
                    ) : null}
                    <Badge variant={statusVariant(a.priority === 'urgent' ? 'injured' : a.category === 'schedule' ? 'warning' : 'info')}>
                      {a.category.toUpperCase()} · {a.priority.toUpperCase()}
                    </Badge>
                    <Badge variant="outline">Audience: {a.target_role.replaceAll('_', ' ')}</Badge>
                  </div>
                  <CardTitle className="flex items-center gap-2">
                    <Megaphone className="h-4 w-4 text-sports" />
                    {a.title}
                  </CardTitle>
                  <CardDescription>
                    Published {formatDateTime(a.published_at)} {a.venue_name ? `· Venue: ${a.venue_name}` : ''}
                  </CardDescription>
                </div>
                {canPost ? (
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => togglePin.mutate(a)} aria-label={a.is_pinned ? 'Unpin' : 'Pin'} title={a.is_pinned ? 'Unpin' : 'Pin'}>
                      <Pin className={`h-4 w-4 ${a.is_pinned ? 'text-accent' : 'text-slate-400'}`} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setEditing(a);
                        setForm({
                          title: a.title,
                          body: a.body,
                          category: a.category,
                          priority: a.priority,
                          target_role: a.target_role,
                          venue_name: a.venue_name || '',
                          is_pinned: a.is_pinned,
                        });
                        setModalOpen(true);
                      }}
                      aria-label={`Edit ${a.title}`}
                    >
                      <Pencil className="h-4 w-4 text-sports" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(a)} aria-label={`Archive ${a.title}`}>
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                ) : null}
              </CardHeader>
              <CardContent>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{a.body}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ModalDialog open={modalOpen} onOpenChange={setModalOpen} title={editing ? 'Edit Announcement' : 'Publish Sports Announcement'}>
        <form onSubmit={(e) => { e.preventDefault(); saveAnnouncement.mutate(); }} className="space-y-4">
          <FormField id="an-title" label="Headline / Title" required>
            <Input id="an-title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </FormField>
          <div className="grid sm:grid-cols-3 gap-3">
            <FormField id="an-cat" label="Category">
              <Select id="an-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="general">General</option>
                <option value="schedule">Schedule Change</option>
                <option value="alert">Urgent Alert</option>
              </Select>
            </FormField>
            <FormField id="an-pri" label="Priority">
              <Select id="an-pri" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="normal">Normal</option>
                <option value="important">Important</option>
                <option value="urgent">Urgent</option>
              </Select>
            </FormField>
            <FormField id="an-role" label="Target Role">
              <Select id="an-role" value={form.target_role} onChange={(e) => setForm({ ...form, target_role: e.target.value })}>
                <option value="all">All Users</option>
                <option value="student_athlete">Student-Athletes</option>
                <option value="coach">Coaches</option>
                <option value="referee">Referees / Officials</option>
                <option value="equipment_manager">Equipment Managers</option>
                <option value="sports_coordinator">Sports Coordinators</option>
                <option value="medical_staff">Medical Staff</option>
              </Select>
            </FormField>
          </div>
          <FormField id="an-ven" label="Related Venue (Optional)">
            <Input id="an-ven" value={form.venue_name} onChange={(e) => setForm({ ...form, venue_name: e.target.value })} />
          </FormField>
          <FormField id="an-body" label="Announcement Message" required>
            <Textarea id="an-body" required value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </FormField>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm({ ...form, is_pinned: e.target.checked })} />
            Pin announcement to top of noticeboard
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={saveAnnouncement.isPending}>
              {editing ? 'Save Changes' : 'Publish'}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title="Archive Announcement"
        message={`Remove announcement "${deleteTarget?.title}"?`}
        confirmLabel="Archive"
        loading={archive.isPending}
        onConfirm={() => {
          if (deleteTarget) archive.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
