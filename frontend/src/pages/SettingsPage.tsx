import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Save, Upload } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, Input, Select } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';

export function SettingsPage() {
  const { settings, refreshSettings } = useAuth();
  const { notify } = useToast();
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    school_name: settings.school_name || 'School / College Sports Department',
    system_name: settings.system_name || 'SC-SMS Sports Management System',
    school_logo_url: settings.school_logo_url || '',
    current_academic_year_id: settings.current_academic_year_id || '',
    semester: settings.semester || '1st Semester',
    primary_color: settings.primary_color || '#142B4A',
    secondary_color: settings.secondary_color || '#2563EB',
    accent_color: settings.accent_color || '#F59E0B',
    allow_multi_sport_athletes: Boolean(settings.allow_multi_sport_athletes),
    require_score_verification: settings.require_score_verification !== false,
  });

  useEffect(() => {
    setForm({
      school_name: settings.school_name || '',
      system_name: settings.system_name || '',
      school_logo_url: settings.school_logo_url || '',
      current_academic_year_id: settings.current_academic_year_id || '',
      semester: settings.semester || '1st Semester',
      primary_color: settings.primary_color || '#142B4A',
      secondary_color: settings.secondary_color || '#2563EB',
      accent_color: settings.accent_color || '#F59E0B',
      allow_multi_sport_athletes: Boolean(settings.allow_multi_sport_athletes),
      require_score_verification: settings.require_score_verification !== false,
    });
  }, [settings]);

  const { data: academicYears = [] } = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => api.get<Array<{ id: string; name: string; semester: string }>>('/api/academic-years'),
  });

  const save = useMutation({
    mutationFn: () =>
      api.put('/api/settings', {
        ...form,
        school_logo_url: form.school_logo_url || null,
        current_academic_year_id: form.current_academic_year_id || null,
      }),
    onSuccess: async () => {
      await refreshSettings();
      notify('System settings updated cleanly');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Unable to save settings', 'error'),
  });

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadPublicMedia('logos', file);
      setForm((f) => ({ ...f, school_logo_url: url }));
      notify('School logo uploaded');
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="System Configuration & Branding"
        description="Configure institutional identity, academic term, roster policies & official verification controls"
      />

      <Card>
        <CardHeader>
          <CardTitle>Institutional Identity &amp; Rules</CardTitle>
          <CardDescription>Changes persist to Supabase PostgreSQL and apply globally across dashboards and PDF/Excel reports.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <FormField id="st-sch" label="School / College Name" required>
                <Input id="st-sch" required value={form.school_name} onChange={(e) => setForm({ ...form, school_name: e.target.value })} />
              </FormField>
              <FormField id="st-sys" label="System Name" required>
                <Input id="st-sys" required value={form.system_name} onChange={(e) => setForm({ ...form, system_name: e.target.value })} />
              </FormField>
            </div>

            <div className="grid sm:grid-cols-2 gap-4 items-end">
              <FormField id="st-logo" label="School Logo URL">
                <Input id="st-logo" type="url" value={form.school_logo_url} onChange={(e) => setForm({ ...form, school_logo_url: e.target.value })} />
              </FormField>
              <div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-navy hover:bg-slate-100">
                  <Upload className="h-4 w-4 text-sports" />
                  <span>{uploading ? 'Uploading...' : 'Upload School Logo'}</span>
                  <input type="file" accept="image/*" className="sr-only" onChange={handleLogoUpload} />
                </label>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <FormField id="st-ay" label="Active Academic Year">
                <Select
                  id="st-ay"
                  value={form.current_academic_year_id}
                  onChange={(e) => setForm({ ...form, current_academic_year_id: e.target.value })}
                >
                  <option value="">Select Academic Year</option>
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      {ay.name} ({ay.semester})
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="st-sem" label="Current Semester">
                <Select id="st-sem" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })}>
                  <option value="1st Semester">1st Semester</option>
                  <option value="2nd Semester">2nd Semester</option>
                  <option value="Summer Term">Summer Term</option>
                </Select>
              </FormField>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <p className="font-bold uppercase text-slate-600">Governance &amp; Compliance Flags</p>
              <label className="flex items-center gap-2.5 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.require_score_verification}
                  onChange={(e) => setForm({ ...form, require_score_verification: e.target.checked })}
                />
                Require Sports Coordinator verification before referee match results update public standings
              </label>
              <label className="flex items-center gap-2.5 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allow_multi_sport_athletes}
                  onChange={(e) => setForm({ ...form, allow_multi_sport_athletes: e.target.checked })}
                />
                Allow student-athletes to register across multiple active teams in the same tournament
              </label>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={save.isPending}>
                <Save className="h-4 w-4" />
                {save.isPending ? 'Saving...' : 'Save Configuration'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
