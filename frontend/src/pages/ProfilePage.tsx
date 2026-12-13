import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Save, UserCircle2 } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, Input, Select } from '@/components/ui/input';
import { TeamBadge } from '@/components/TeamLogo';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';
import type { Athlete } from '@/types';

interface SelfProfileRes {
  profile: { id: string; username: string; email: string; full_name: string; avatar_url: string | null };
  athlete: Athlete | null;
  teams: Array<{
    id: string;
    jersey_number: number | null;
    position: string | null;
    is_captain: boolean;
    teams?: { id: string; name: string; division: string; logo_url?: string | null } | null;
  }>;
}

export function ProfilePage() {
  const { user, refreshProfile } = useAuth();
  const { notify } = useToast();
  const qc = useQueryClient();
  const [uploading, setUploading] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['my-athlete-profile'],
    queryFn: () => api.get<SelfProfileRes>('/api/athletes/me/profile'),
  });

  const [form, setForm] = useState({
    student_id_number: '',
    first_name: '',
    last_name: '',
    course: '',
    year_level: '',
    section: '',
    date_of_birth: '',
    gender: 'Open' as Athlete['gender'],
    contact_number: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    height_cm: '',
    weight_kg: '',
    jersey_number: '',
    position: '',
    photo_url: '',
  });

  useEffect(() => {
    if (!data) return;
    const ath = data.athlete;
    const full = ath?.full_name || data.profile?.full_name || user?.fullName || '';
    const parts = full.trim().split(' ');
    setForm({
      student_id_number: ath?.student_id_number || '',
      first_name: ath?.first_name || parts[0] || '',
      last_name: ath?.last_name || parts.slice(1).join(' ') || '',
      course: ath?.course || '',
      year_level: ath?.year_level || '',
      section: ath?.section || '',
      date_of_birth: ath?.date_of_birth || '',
      gender: (ath?.gender as Athlete['gender']) || 'Open',
      contact_number: ath?.contact_number || '',
      emergency_contact_name: ath?.emergency_contact_name || '',
      emergency_contact_phone: ath?.emergency_contact_phone || '',
      height_cm: ath?.height_cm ? String(ath.height_cm) : '',
      weight_kg: ath?.weight_kg ? String(ath.weight_kg) : '',
      jersey_number: ath?.jersey_number !== null && ath?.jersey_number !== undefined ? String(ath.jersey_number) : '',
      position: ath?.position || '',
      photo_url: ath?.photo_url || data.profile?.avatar_url || '',
    });
  }, [data, user]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.put('/api/athletes/me/profile', {
        ...form,
        height_cm: form.height_cm ? Number(form.height_cm) : null,
        weight_kg: form.weight_kg ? Number(form.weight_kg) : null,
        jersey_number: form.jersey_number ? Number(form.jersey_number) : null,
        date_of_birth: form.date_of_birth || null,
        photo_url: form.photo_url || null,
      }),
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['my-athlete-profile'] });
      await refreshProfile();
      notify('Profile updated cleanly', 'Your athlete details & profile picture have been saved.');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Unable to save profile', 'error'),
  });

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setUploading(true);
    try {
      const url = await uploadPublicMedia('athletes', file, user.id);
      setForm((f) => ({ ...f, photo_url: url }));
      notify('Profile photo uploaded', 'Click Save Profile to confirm changes.');
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (isLoading) {
    return <p className="text-sm text-slate-500 p-6">Loading your athletic profile...</p>;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="My Athlete Profile"
        description="Upload your profile picture and keep your student-athlete information & emergency contacts current"
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <Card>
          <CardContent className="p-6 flex flex-col items-center text-center">
            {form.photo_url ? (
              <img
                src={form.photo_url}
                alt="Profile Avatar"
                className="h-28 w-28 rounded-2xl object-cover border-2 border-navy/15 shadow-sm"
              />
            ) : (
              <div className="flex h-28 w-28 items-center justify-center rounded-2xl bg-navy text-accent font-black text-3xl">
                <UserCircle2 className="h-14 w-14" />
              </div>
            )}
            <h2 className="mt-4 text-lg font-extrabold text-navy">
              {`${form.first_name} ${form.last_name}`.trim() || user?.fullName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">@{user?.username} · {user?.email}</p>
            {data?.athlete?.status ? (
              <Badge variant={statusVariant(data.athlete.status)} className="mt-2">
                {data.athlete.status}
              </Badge>
            ) : null}

            <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-navy hover:bg-slate-100">
              <Camera className="h-4 w-4 text-sports" />
              <span>{uploading ? 'Uploading Photo...' : 'Upload Profile Picture'}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={handlePhotoUpload} />
            </label>

            <div className="mt-6 w-full border-t border-slate-100 pt-4 text-left">
              <p className="text-[11px] font-bold uppercase text-slate-400 mb-2">Assigned Teams</p>
              {!data?.teams || data.teams.length === 0 ? (
                <p className="text-xs text-slate-500">Not assigned to a team roster yet.</p>
              ) : (
                <div className="space-y-2">
                  {data.teams.map((tm) => (
                    <div key={tm.id} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs">
                      <TeamBadge name={tm.teams?.name || 'Team'} logoUrl={tm.teams?.logo_url} size="sm" />
                      <div className="min-w-0">
                        <p className="font-bold text-navy truncate">{tm.teams?.name}</p>
                        <p className="text-slate-500">{tm.teams?.division} {tm.jersey_number ? `· #${tm.jersey_number}` : ''}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Personal &amp; Athletic Information</CardTitle>
            <CardDescription>Updates sync directly to your PostgreSQL student-athlete record</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => { e.preventDefault(); saveMutation.mutate(); }} className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <FormField id="mp-sid" label="Student ID">
                  <Input id="mp-sid" value={form.student_id_number} onChange={(e) => setForm({ ...form, student_id_number: e.target.value })} />
                </FormField>
                <FormField id="mp-fn" label="First Name" required>
                  <Input id="mp-fn" required value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
                </FormField>
                <FormField id="mp-ln" label="Last Name" required>
                  <Input id="mp-ln" required value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
                </FormField>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <FormField id="mp-course" label="Course / Program">
                  <Input id="mp-course" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} />
                </FormField>
                <FormField id="mp-year" label="Year Level">
                  <Input id="mp-year" value={form.year_level} onChange={(e) => setForm({ ...form, year_level: e.target.value })} />
                </FormField>
                <FormField id="mp-sec" label="Section">
                  <Input id="mp-sec" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} />
                </FormField>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <FormField id="mp-dob" label="Date of Birth">
                  <Input id="mp-dob" type="date" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
                </FormField>
                <FormField id="mp-gen" label="Gender">
                  <Select id="mp-gen" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value as Athlete['gender'] })}>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Open">Open</option>
                    <option value="Other">Other</option>
                  </Select>
                </FormField>
                <FormField id="mp-ph" label="Contact Number">
                  <Input id="mp-ph" type="tel" value={form.contact_number} onChange={(e) => setForm({ ...form, contact_number: e.target.value })} />
                </FormField>
              </div>

              <div className="grid sm:grid-cols-4 gap-3">
                <FormField id="mp-jrs" label="Preferred Jersey #">
                  <Input id="mp-jrs" type="number" value={form.jersey_number} onChange={(e) => setForm({ ...form, jersey_number: e.target.value })} />
                </FormField>
                <FormField id="mp-pos" label="Position">
                  <Input id="mp-pos" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
                </FormField>
                <FormField id="mp-ht" label="Height (cm)">
                  <Input id="mp-ht" type="number" value={form.height_cm} onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
                </FormField>
                <FormField id="mp-wt" label="Weight (kg)">
                  <Input id="mp-wt" type="number" value={form.weight_kg} onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
                </FormField>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <FormField id="mp-en" label="Emergency Contact Name">
                  <Input id="mp-en" value={form.emergency_contact_name} onChange={(e) => setForm({ ...form, emergency_contact_name: e.target.value })} />
                </FormField>
                <FormField id="mp-ep" label="Emergency Contact Phone">
                  <Input id="mp-ep" type="tel" value={form.emergency_contact_phone} onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })} />
                </FormField>
              </div>

              <div className="flex justify-end pt-2">
                <Button type="submit" variant="primary" disabled={saveMutation.isPending}>
                  <Save className="h-4 w-4" />
                  {saveMutation.isPending ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
