import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Save, UserCircle2 } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { TeamBadge } from '@/components/TeamLogo';
import { Badge, statusVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField, Input, Select } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { uploadPublicMedia } from '@/lib/supabase';
import { ROLE_LABELS, type Athlete } from '@/types';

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

  const isAthlete = user?.role === 'student_athlete';

  const { data, isLoading } = useQuery({
    queryKey: ['my-account-profile', user?.id],
    queryFn: () => api.get<SelfProfileRes>('/api/auth/profile'),
    enabled: Boolean(user),
  });

  // Account fields (for ALL roles including Admin)
  const [accountForm, setAccountForm] = useState({
    full_name: '',
    avatar_url: '',
  });

  // Extended Student-Athlete fields (only when role === 'student_athlete')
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
    const pic = ath?.photo_url || data.profile?.avatar_url || user?.avatarUrl || '';
    setAccountForm({
      full_name: data.profile?.full_name || user?.fullName || '',
      avatar_url: data.profile?.avatar_url || pic,
    });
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
      photo_url: pic,
    });
  }, [data, user]);

  const saveAccountMutation = useMutation({
    mutationFn: () =>
      api.put('/api/auth/profile', {
        full_name: accountForm.full_name,
        avatar_url: accountForm.avatar_url || null,
      }),
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ['my-account-profile'] });
      await refreshProfile();
      notify('Profile updated cleanly', 'Your display name & profile picture have been saved.');
    },
    onError: (err) => notify('Update failed', err instanceof Error ? err.message : 'Unable to save profile', 'error'),
  });

  const saveAthleteMutation = useMutation({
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
      qc.invalidateQueries({ queryKey: ['my-account-profile'] });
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
      const folder = isAthlete ? 'athletes' : 'avatars';
      const url = await uploadPublicMedia(folder, file, user.id);
      setAccountForm((f) => ({ ...f, avatar_url: url }));
      setForm((f) => ({ ...f, photo_url: url }));
      notify('Profile photo uploaded', 'Click Save Profile to confirm changes.');
    } catch (err) {
      notify('Upload failed', err instanceof Error ? err.message : 'Storage upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  if (isLoading) {
    return <p className="text-sm text-slate-500 p-6">Loading your profile...</p>;
  }

  const displayAvatar = isAthlete ? form.photo_url : accountForm.avatar_url;
  const displayName = isAthlete
    ? `${form.first_name} ${form.last_name}`.trim() || user?.fullName
    : accountForm.full_name || user?.fullName;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="My Account Profile & Photo"
        description={
          isAthlete
            ? 'Upload your profile picture and keep your student-athlete information & emergency contacts current'
            : 'Upload your profile photo and manage your display identity'
        }
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <Card>
          <CardContent className="p-6 flex flex-col items-center text-center">
            {displayAvatar ? (
              <img
                src={displayAvatar}
                alt="Profile Avatar"
                className="h-28 w-28 rounded-2xl object-cover border-2 border-navy/15 shadow-sm"
              />
            ) : (
              <div className="flex h-28 w-28 items-center justify-center rounded-2xl bg-navy text-accent font-black text-3xl">
                <UserCircle2 className="h-14 w-14" />
              </div>
            )}

            <h2 className="mt-4 text-lg font-extrabold text-navy">{displayName}</h2>
            <p className="text-xs text-slate-500 mt-0.5">@{user?.username} · {user?.email}</p>
            {user ? (
              <Badge variant="info" className="mt-2">
                {ROLE_LABELS[user.role]}
              </Badge>
            ) : null}
            {isAthlete && data?.athlete?.status ? (
              <Badge variant={statusVariant(data.athlete.status)} className="mt-1.5">
                {data.athlete.status}
              </Badge>
            ) : null}

            <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-bold text-navy hover:bg-slate-100">
              <Camera className="h-4 w-4 text-sports" />
              <span>{uploading ? 'Uploading Photo...' : 'Upload Profile Picture'}</span>
              <input type="file" accept="image/*" className="sr-only" onChange={handlePhotoUpload} />
            </label>

            {isAthlete ? (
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
                          <p className="text-slate-500">
                            {tm.teams?.division} {tm.jersey_number ? `· #${tm.jersey_number}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>

        {isAthlete ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Personal &amp; Athletic Information</CardTitle>
              <CardDescription>Updates sync directly to your PostgreSQL profile &amp; athlete record</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); saveAthleteMutation.mutate(); }} className="space-y-4">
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
                  <Button type="submit" variant="primary" disabled={saveAthleteMutation.isPending}>
                    <Save className="h-4 w-4" />
                    {saveAthleteMutation.isPending ? 'Saving...' : 'Save Profile'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        ) : (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Profile Details &amp; Avatar</CardTitle>
              <CardDescription>
                Update your display name or upload a custom profile picture shown in the header across the portal
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => { e.preventDefault(); saveAccountMutation.mutate(); }} className="space-y-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <FormField id="up-fn" label="Full Name" required>
                    <Input
                      id="up-fn"
                      required
                      value={accountForm.full_name}
                      onChange={(e) => setAccountForm({ ...accountForm, full_name: e.target.value })}
                    />
                  </FormField>
                  <FormField id="up-un" label="Username">
                    <Input id="up-un" value={user?.username || ''} disabled className="bg-slate-100" />
                  </FormField>
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <FormField id="up-em" label="Email Address">
                    <Input id="up-em" value={user?.email || ''} disabled className="bg-slate-100" />
                  </FormField>
                  <FormField id="up-av" label="Profile Picture URL (or upload left)">
                    <Input
                      id="up-av"
                      type="url"
                      value={accountForm.avatar_url}
                      onChange={(e) => setAccountForm({ ...accountForm, avatar_url: e.target.value })}
                      placeholder="https://... or upload photo"
                    />
                  </FormField>
                </div>
                <div className="flex justify-end pt-2">
                  <Button type="submit" variant="primary" disabled={saveAccountMutation.isPending}>
                    <Save className="h-4 w-4" />
                    {saveAccountMutation.isPending ? 'Saving...' : 'Save Profile'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
