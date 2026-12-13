import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';

interface AuditRow {
  id: string;
  actor_name: string | null;
  actor_role: string | null;
  module_name: string;
  action_type: string;
  entity_table: string | null;
  entity_id: string | null;
  summary: string;
  created_at: string;
}

export function AuditLogsPage() {
  const [moduleFilter, setModuleFilter] = useState('');

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['audit-logs', moduleFilter],
    queryFn: () => api.get<AuditRow[]>(`/api/audit-logs${moduleFilter ? `?module=${moduleFilter}` : ''}`),
  });

  const cols: ColumnDef<AuditRow>[] = [
    {
      key: 'created_at',
      header: 'Timestamp',
      sortable: true,
      render: (r) => <span className="text-xs font-mono text-slate-500 whitespace-nowrap">{formatDateTime(r.created_at)}</span>,
    },
    {
      key: 'actor_name',
      header: 'Actor & Role',
      render: (r) => (
        <div>
          <p className="font-bold text-navy text-xs">{r.actor_name || 'System'}</p>
          <p className="text-[11px] text-slate-500">{r.actor_role || 'system'}</p>
        </div>
      ),
    },
    {
      key: 'module_name',
      header: 'Module & Action',
      render: (r) => (
        <div className="flex gap-1.5">
          <Badge variant="outline">{r.module_name}</Badge>
          <Badge variant="info">{r.action_type}</Badge>
        </div>
      ),
    },
    {
      key: 'summary',
      header: 'Activity Summary',
      render: (r) => <span className="text-xs text-slate-700">{r.summary}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="System Audit Trail"
        description="Immutable database activity history tracking creations, modifications, verifications & archival operations"
      />
      <DataTable
        caption="System audit log trail"
        rows={logs}
        columns={cols}
        rowKey={(r) => r.id}
        loading={isLoading}
        searchPlaceholder="Search actor, module, or summary..."
        filterSlot={
          <Select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="w-44"
          >
            <option value="">All Modules</option>
            {['athletes', 'teams', 'coaches', 'sports', 'events', 'tournaments', 'schedules', 'results', 'performance', 'attendance', 'equipment', 'facilities', 'medical', 'announcements', 'users', 'settings'].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
        }
      />
    </div>
  );
}
