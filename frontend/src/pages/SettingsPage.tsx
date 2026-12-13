import React, { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Save, Upload } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, Input, Select, Textarea } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';

export function SettingsPage() {
  const { settings, refreshSettings } = useAuth();
  const { notify } = useToast();
  const [uploadingLogo, setUploadingLogo] = useState<'dashboard' | 'login' | null>(null);

  const [form, setForm] = useState({
    school_name: settings.school_name || 'School / College Sports Department',
    system_name: settings.system_name || 'SC-SMS Sports Management System',
    dashboard_header_label: settings.dashboard_header_label || 'SC-SMS',
    school_logo_url: settings.school_logo_url || '',
    login_logo_url: settings.login_logo_url || '',
    login_heading: settings.login_heading || 'PLEASE LOG IN',
    login_description:
      settings.login_description ||
      'School & College Sports Portal — Sign in with your institutional credentials.',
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
      dashboard_header_label: settings.dashboard_header_label || 'SC-SMS',
      school_logo_url: settings.school_logo_url || '',
      login_logo_url: settings.login_logo_url || '',
      login_heading: settings.login_heading || 'PLEASE LOG IN',
      login_description: settings.login_description || '',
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
        login_logo_url: form.login_logo_url || null,
        login_description: form.login_description || null,
        current_academic_year_id: form.current_academic_year_id || null,
      }),
    onSuccess: async () => {
      await refreshSettings();
      notify('System settings & branding saved!', 'Logos, login description, and dashboard header updated live.');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Unable to save settings', 'error'),
  });

  const handleLogoUpload = async (target: 'dashboard' | 'login', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(target);
    try {
      const url = await uploadPublicMedia('logos', file);
      if (target === 'dashboard') {
        setForm((f) => ({ ...f, school_logo_url: url }));
        notify('Dashboard logo uploaded', 'Click Save Configuration to apply.');
      } else {
        setForm((f) => ({ ...f, login_logo_url: url }));
        notify('Login crest logo uploaded', 'Click Save Configuration to apply.');
      }
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage failed', 'error');
    } finally {
      setUploadingLogo(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="System Configuration & Branding"
        description="Edit Dashboard & Login logos, Login description, Dashboard header label, academic term & verification rules"
      />

      <Card>
        <CardHeader>
          <CardTitle>Institutional Identity, Logos &amp; Header Labels</CardTitle>
          <CardDescription>
            Updates persist to Supabase PostgreSQL and apply immediately to the Login Page, Dashboard headers, and reports.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-5">
            <div className="grid sm:grid-cols-3 gap-4">
              <FormField id="st-hdr" label="Dashboard Header Label" required>
                <Input
                  id="st-hdr"
                  required
                  value={form.dashboard_header_label}
                  onChange={(e) => setForm({ ...form, dashboard_header_label: e.target.value })}
                  placeholder="e.g. ACLC Sports"
                />
              </FormField>
              <FormField id="st-sys" label="System Name (Sidebar Title)" required>
                <Input id="st-sys" required value={form.system_name} onChange={(e) => setForm({ ...form, system_name: e.target.value })} />
              </FormField>
              <FormField id="st-sch" label="School / Department Name" required>
                <Input id="st-sch" required value={form.school_name} onChange={(e) => setForm({ ...form, school_name: e.target.value })} />
              </FormField>
            </div>

            {/* Dashboard Logo + Login Logo Uploaders */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase text-navy">Dashboard / Sidebar Logo</p>
                  {form.school_logo_url ? (
                    <img src={form.school_logo_url} alt="Dashboard logo preview" className="h-9 w-9 rounded-lg object-cover border border-slate-200 bg-white" />
                  ) : null}
                </div>
                <FormField id="st-logo" label="Dashboard Logo Image URL">
                  <Input
                    id="st-logo"
                    type="url"
                    value={form.school_logo_url}
                    onChange={(e) => setForm({ ...form, school_logo_url: e.target.value })}
                    placeholder="https://... or upload image"
                  />
                </FormField>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy hover:bg-slate-100">
                    <Upload className="h-4 w-4 text-sports" />
                    <span>{uploadingLogo === 'dashboard' ? 'Uploading...' : 'Upload Dashboard Logo'}</span>
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => handleLogoUpload('dashboard', e)} />
                  </label>
                  {form.school_logo_url ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, school_logo_url: '' })}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase text-navy">Login Page Crest Logo</p>
                  {form.login_logo_url || form.school_logo_url ? (
                    <img
                      src={form.login_logo_url || form.school_logo_url}
                      alt="Login crest preview"
                      className="h-9 w-9 rounded-lg object-cover border border-slate-200 bg-white"
                    />
                  ) : null}
                </div>
                <FormField id="st-login-logo" label="Login Logo Image URL (optional; falls back to Dashboard Logo)">
                  <Input
                    id="st-login-logo"
                    type="url"
                    value={form.login_logo_url}
                    onChange={(e) => setForm({ ...form, login_logo_url: e.target.value })}
                    placeholder="https://... or upload image"
                  />
                </FormField>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy hover:bg-slate-100">
                    <Upload className="h-4 w-4 text-sports" />
                    <span>{uploadingLogo === 'login' ? 'Uploading...' : 'Upload Login Logo'}</span>
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => handleLogoUpload('login', e)} />
                  </label>
                  {form.login_logo_url ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, login_logo_url: '' })}>
                      Clear
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Login Page Heading & Editable Description */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <p className="text-xs font-bold uppercase text-navy">Login Page Copy</p>
              <FormField id="st-lhead" label="Login Heading" required>
                <Input
                  id="st-lhead"
                  required
                  value={form.login_heading}
                  onChange={(e) => setForm({ ...form, login_heading: e.target.value })}
                  placeholder="PLEASE LOG IN"
                />
              </FormField>
              <FormField
                id="st-ldesc"
                label="Login Page Description"
                hint="Shown cleanly below the login heading. Username and Password labels remain fixed."
              >
                <Textarea
                  id="st-ldesc"
                  value={form.login_description}
                  onChange={(e) => setForm({ ...form, login_description: e.target.value })}
                  placeholder="Enter welcome message or campus sports event note..."
                />
              </FormField>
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
                Require Sports Coordinator verification flag tracking on official score submissions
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
