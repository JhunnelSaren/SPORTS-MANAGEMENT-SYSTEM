import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Save } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, Select } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { formatDateOnly, formatDateTime } from '@/lib/utils';
import type { Athlete } from '@/types';

interface AttendanceSummaryRes {
  records: Array<{
    id: string;
    kind: string;
    session_id: string;
    athlete_id: string;
    status: string;
    notes: string | null;
    recorded_at: string;
  }>;
  athleteSummaries: Array<{
    athlete_id: string;
    full_name: string;
    student_id_number: string | null;
    present: number;
    absent: number;
    late: number;
    excused: number;
    total: number;
    attendance_rate: number;
  }>;
}

export function AttendancePage() {
  const { hasRole } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const canRecord = hasRole('super_admin', 'sports_coordinator', 'coach');

  const [activityKind, setActivityKind] = useState<'training' | 'match'>('training');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [statuses, setStatuses] = useState<Record<string, 'present' | 'absent' | 'late' | 'excused'>>({});

  const { data: attData, isLoading } = useQuery({
    queryKey: ['attendance-summary'],
    queryFn: () => api.get<AttendanceSummaryRes>('/api/attendance/summary'),
  });
  const { data: trainings = [] } = useQuery({
    queryKey: ['training-sessions'],
    queryFn: () => api.get<Array<{ id: string; title: string; team_id: string; session_date: string }>>('/api/training-sessions'),
  });
  const { data: schedules = [] } = useQuery({
    queryKey: ['schedules'],
    queryFn: () =>
      api.get<Array<{ id: string; bracket_slot: string | null; scheduled_start: string; team_a?: { name: string }; team_b?: { name: string } }>>('/api/schedules'),
  });
  const { data: athletes = [] } = useQuery({ queryKey: ['athletes'], queryFn: () => api.get<Athlete[]>('/api/athletes') });

  const activeSessionId = useMemo(() => {
    if (selectedSessionId) return selectedSessionId;
    return activityKind === 'training' ? trainings[0]?.id || '' : schedules[0]?.id || '';
  }, [selectedSessionId, activityKind, trainings, schedules]);

  const activeAthletes = useMemo(() => athletes.filter((a) => a.status === 'ACTIVE' || a.status === 'INJURED'), [athletes]);

  const markAllAs = (status: 'present' | 'absent' | 'late' | 'excused') => {
    const next: Record<string, 'present' | 'absent' | 'late' | 'excused'> = {};
    for (const a of activeAthletes) next[a.id] = status;
    setStatuses(next);
  };

  const saveAttendance = useMutation({
    mutationFn: () => {
      // Save explicit selections or default every displayed athlete to 'present'
      const entries = activeAthletes.map((a) => ({
        athlete_id: a.id,
        status: statuses[a.id] || 'present',
      }));
      const url =
        activityKind === 'training'
          ? `/api/attendance/training/${activeSessionId}`
          : `/api/attendance/match/${activeSessionId}`;
      return api.put(url, { entries });
    },
    onSuccess: (res: unknown) => {
      qc.invalidateQueries({ queryKey: ['attendance-summary'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      const data = res as { saved_count?: number };
      notify('Attendance saved cleanly', `${data?.saved_count ?? activeAthletes.length} athlete record(s) persisted.`);
    },
    onError: (err) => notify('Attendance error', err instanceof Error ? err.message : 'Unable to save', 'error'),
  });

  const summaryCols: ColumnDef<AttendanceSummaryRes['athleteSummaries'][number]>[] = [
    {
      key: 'full_name',
      header: 'Student-Athlete',
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-bold text-navy">{r.full_name}</p>
          <p className="text-xs text-slate-500">{r.student_id_number || '—'}</p>
        </div>
      ),
    },
    { key: 'present', header: 'Present', sortable: true, render: (r) => <Badge variant="success">{r.present}</Badge> },
    { key: 'late', header: 'Late', sortable: true, render: (r) => <Badge variant="warning">{r.late}</Badge> },
    { key: 'excused', header: 'Excused', sortable: true, render: (r) => <Badge variant="info">{r.excused}</Badge> },
    { key: 'absent', header: 'Absent', sortable: true, render: (r) => <Badge variant="danger">{r.absent}</Badge> },
    {
      key: 'attendance_rate',
      header: 'Attendance Rate',
      sortable: true,
      render: (r) => (
        <div className="flex items-center gap-2 min-w-[120px]">
          <div className="h-2 flex-1 rounded-full bg-slate-200 overflow-hidden">
            <div className="h-full bg-sports" style={{ width: `${r.attendance_rate}%` }} />
          </div>
          <span className="text-xs font-bold text-navy">{r.attendance_rate}%</span>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Training & Competition Attendance"
        description="Prevent duplicate athlete entries per session and calculate live attendance percentages"
      />

      {canRecord ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-sports" /> Record Roll Call
            </CardTitle>
            <CardDescription>Choose training or competition session, mark athletes (defaults to Present), and save cleanly.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <FormField id="att-kind" label="Session Type">
                <Select
                  id="att-kind"
                  value={activityKind}
                  onChange={(e) => {
                    setActivityKind(e.target.value as 'training' | 'match');
                    setSelectedSessionId('');
                    setStatuses({});
                  }}
                >
                  <option value="training">Training Session</option>
                  <option value="match">Competition Match</option>
                </Select>
              </FormField>
              <FormField id="att-sess" label="Select Session">
                <Select
                  id="att-sess"
                  value={activeSessionId}
                  onChange={(e) => {
                    setSelectedSessionId(e.target.value);
                    setStatuses({});
                  }}
                >
                  {activityKind === 'training'
                    ? trainings.map((tr) => (
                        <option key={tr.id} value={tr.id}>
                          {tr.title} ({formatDateOnly(tr.session_date)})
                        </option>
                      ))
                    : schedules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.team_a?.name || 'TBD'} vs {m.team_b?.name || 'TBD'} ({formatDateTime(m.scheduled_start)})
                        </option>
                      ))}
                </Select>
              </FormField>
            </div>

            {activeSessionId && activeAthletes.length > 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-500">Quick Mark All ({activeAthletes.length} athletes):</span>
                  <div className="flex gap-1.5">
                    <Button type="button" size="sm" variant="outline" onClick={() => markAllAs('present')}>All Present</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => markAllAs('late')}>All Late</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => markAllAs('absent')}>All Absent</Button>
                  </div>
                </div>
                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {activeAthletes.map((ath) => {
                    const current = statuses[ath.id] || 'present';
                    return (
                      <div key={ath.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                        <div>
                          <p className="font-semibold text-navy">{ath.full_name}</p>
                          <p className="text-xs text-slate-500">{ath.student_id_number || 'No ID'}</p>
                        </div>
                        <div className="flex gap-1.5">
                          {(['present', 'late', 'excused', 'absent'] as const).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => setStatuses((p) => ({ ...p, [ath.id]: opt }))}
                              className={`rounded-md px-2.5 py-1 text-xs font-bold capitalize border ${
                                current === opt
                                  ? opt === 'present'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : opt === 'late'
                                      ? 'bg-amber-500 text-white border-amber-500'
                                      : opt === 'excused'
                                        ? 'bg-sports text-white border-sports'
                                        : 'bg-red-600 text-white border-red-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    disabled={saveAttendance.isPending}
                    onClick={() => saveAttendance.mutate()}
                  >
                    <Save className="h-4 w-4" />
                    {saveAttendance.isPending ? 'Saving...' : `Save Roll Call (${activeAthletes.length})`}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Create a {activityKind === 'training' ? 'training session' : 'match schedule'} and register athletes first.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <DataTable
        caption="Athlete attendance percentages"
        rows={attData?.athleteSummaries || []}
        columns={summaryCols}
        rowKey={(r) => r.athlete_id}
        loading={isLoading}
        searchPlaceholder="Search athlete attendance..."
      />
    </div>
  );
}
