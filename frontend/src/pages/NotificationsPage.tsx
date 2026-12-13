import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

interface NotificationRow {
  id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string;
}

export function NotificationsPage() {
  const { notify } = useToast();
  const qc = useQueryClient();

  const { data: items = [], isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<NotificationRow[]>('/api/notifications'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => api.patch(`/api/notifications/${id}/read`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const markAll = useMutation({
    mutationFn: () => api.post('/api/notifications/read-all', {}),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      notify('All notifications marked read');
    },
  });

  const unread = items.filter((n) => !n.is_read).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications Inbox"
        description="Real-time alerts for game schedules, official bulletins, and competition updates"
        actions={
          unread > 0 ? (
            <Button variant="outline" onClick={() => markAll.mutate()} disabled={markAll.isPending}>
              <CheckCheck className="h-4 w-4" />
              Mark All Read ({unread})
            </Button>
          ) : null
        }
      />

      <Card>
        <CardContent className="divide-y divide-slate-100 p-0">
          {isLoading ? (
            <p className="p-8 text-center text-sm text-slate-500">Loading notifications...</p>
          ) : items.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">No notifications in your inbox yet.</p>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                className={`flex items-start justify-between gap-4 p-4 ${n.is_read ? 'bg-white' : 'bg-blue-50/40'}`}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 rounded-lg p-2 ${n.is_read ? 'bg-slate-100 text-slate-500' : 'bg-sports text-white'}`}>
                    <Bell className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-navy">{n.title}</p>
                      <Badge variant={statusVariant(n.type === 'alert' ? 'injured' : 'info')}>{n.type}</Badge>
                      {!n.is_read ? <Badge variant="warning">Unread</Badge> : null}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    <p className="text-[11px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</p>
                  </div>
                </div>
                {!n.is_read ? (
                  <Button variant="ghost" size="sm" onClick={() => markRead.mutate(n.id)}>
                    <Check className="h-4 w-4" /> Mark Read
                  </Button>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
